#include "robovm.h"

#include <cmath>
#include <cstring>

namespace robovm {

namespace {

constexpr double kDeg = 3.14159265358979323846 / 180.0;

inline uint16_t rd16(const uint8_t* p) { return (uint16_t)(p[0] | (p[1] << 8)); }
inline uint32_t rd32(const uint8_t* p) {
  return (uint32_t)p[0] | ((uint32_t)p[1] << 8) | ((uint32_t)p[2] << 16) | ((uint32_t)p[3] << 24);
}

// NaN never enters the VM.
inline double num(double x) { return x != x ? 0.0 : x; }

// JS Math.min / Math.max semantics (NaN propagates, -0 < +0).
inline double jsMin(double a, double b) {
  if (a != a || b != b) return NAN;
  if (a == 0 && b == 0) return std::signbit(a) ? a : b;
  return a < b ? a : b;
}
inline double jsMax(double a, double b) {
  if (a != a || b != b) return NAN;
  if (a == 0 && b == 0) return std::signbit(a) ? b : a;
  return a > b ? a : b;
}

double binary(Op op, double a, double b) {
  switch (op) {
    case Op::ADD: return a + b;
    case Op::SUB: return a - b;
    case Op::MUL: return a * b;
    case Op::DIV: return b == 0 ? 0 : a / b;
    case Op::MOD: {
      if (b == 0) return 0;
      double r = std::fmod(a, b);
      if (r != 0 && ((r < 0) != (b < 0))) r += b;
      return r;
    }
    case Op::EQ: return a == b ? 1 : 0;
    case Op::NE: return a != b ? 1 : 0;
    case Op::LT: return a < b ? 1 : 0;
    case Op::LE: return a <= b ? 1 : 0;
    case Op::GT: return a > b ? 1 : 0;
    case Op::GE: return a >= b ? 1 : 0;
    case Op::AND: return (a != 0 && b != 0) ? 1 : 0;
    case Op::OR: return (a != 0 || b != 0) ? 1 : 0;
    default: return 0;
  }
}


}  // namespace

// ---------------------------------------------------------------- format

uint32_t crc32(const uint8_t* data, size_t len) {
  uint32_t c = 0xffffffffu;
  for (size_t i = 0; i < len; i++) {
    c ^= data[i];
    for (int k = 0; k < 8; k++) c = (c & 1) ? 0xedb88320u ^ (c >> 1) : c >> 1;
  }
  return c ^ 0xffffffffu;
}

namespace {

enum Operand : uint8_t { OpNone, OpGlobal, OpLocal, OpList, OpFunc, OpNative, OpTarget };

Operand operandKind(uint8_t opc) {
  switch ((Op)opc) {
    case Op::LOAD_G:
    case Op::STORE_G: return OpGlobal;
    case Op::LOAD_L:
    case Op::STORE_L: return OpLocal;
    case Op::LIST_GET:
    case Op::LIST_SET:
    case Op::LIST_LEN:
    case Op::LIST_ADD:
    case Op::LIST_CLEAR: return OpList;
    case Op::CALL: return OpFunc;
    case Op::NATIVE: return OpNative;
    case Op::JMP:
    case Op::JZ:
    case Op::JNZ: return OpTarget;
    default: return OpNone;
  }
}

uint8_t gStarts[(kMaxCodeSize + 8) / 8];

bool verify(const Program& p, const char** err) {
  auto fail = [&](const char* m) {
    *err = m;
    return false;
  };
  const uint8_t* code = p.code;
  const uint32_t codeLen = p.codeLen;
  if (p.globals > kMaxGlobals) return fail("too many globals");
  uint32_t total = 0;
  for (int i = 0; i < p.nLists; i++) total += p.listCap[i];
  if (total > kMaxListElements) return fail("lists too large");
  if (codeLen > kMaxCodeSize) return fail("code too large");
  if (codeLen > 0 && p.nFunctions == 0) return fail("code without functions");
  if (p.nFunctions > 0 && p.functions[0].address != 0) return fail("first function must start at 0");
  for (int i = 0; i < p.nFunctions; i++) {
    const FunctionInfo& f = p.functions[i];
    if (f.nargs > f.nlocals) return fail("nargs > nlocals");
    if (f.nlocals > kStackSize) return fail("too many locals");
    if (i > 0 && f.address <= p.functions[i - 1].address) return fail("functions must be in address order");
    if (f.address >= codeLen) return fail("function address out of code");
  }
  for (int i = 0; i < p.nHandlers; i++) {
    const HandlerInfo& h = p.handlers[i];
    if (h.event >= kEventCount) return fail("bad handler event");
    if (h.func >= p.nFunctions) return fail("bad handler function");
    if (p.functions[h.func].nargs > 1) return fail("handler function takes more than 1 argument");
  }
  for (int fi = 0; fi < p.nFunctions; fi++) {
    const uint32_t start = p.functions[fi].address;
    const uint32_t end = fi + 1 < p.nFunctions ? p.functions[fi + 1].address : codeLen;
    memset(gStarts + start / 8, 0, end / 8 - start / 8 + 1);
    uint32_t pc = start;
    uint8_t last = 0;
    while (pc < end) {
      uint8_t opc = code[pc];
      uint8_t size = kOpSize[opc];
      if (size == 0) return fail("bad opcode");
      if (pc + size > end) return fail("instruction crosses function end");
      gStarts[pc / 8] |= (uint8_t)(1u << (pc % 8));
      uint8_t v = code[pc + 1];
      switch (operandKind(opc)) {
        case OpGlobal: if (v >= p.globals) return fail("global out of range"); break;
        case OpLocal: if (v >= p.functions[fi].nlocals) return fail("local out of range"); break;
        case OpList: if (v >= p.nLists) return fail("list out of range"); break;
        case OpFunc: if (v >= p.nFunctions) return fail("function out of range"); break;
        case OpNative: if (v >= kNativeCount) return fail("native out of range"); break;
        default: break;
      }
      last = opc;
      pc += size;
    }
    if (last != (uint8_t)Op::RET && last != (uint8_t)Op::HALT && last != (uint8_t)Op::STOP_ALL &&
        last != (uint8_t)Op::JMP)
      return fail("function does not end with RET, HALT, STOP_ALL or JMP");
    pc = start;
    while (pc < end) {
      uint8_t opc = code[pc];
      if (operandKind(opc) == OpTarget) {
        uint32_t t = rd16(code + pc + 1);
        if (t < start || t >= end || !(gStarts[t / 8] & (1u << (t % 8)))) return fail("bad jump target");
      }
      pc += kOpSize[opc];
    }
  }
  return true;
}

}  // namespace

bool loadProgram(const uint8_t* b, size_t len, Program& out, const char** err) {
  const char* dummy;
  if (!err) err = &dummy;
  auto fail = [&](const char* m) {
    *err = m;
    return false;
  };
  if (len < kHeaderSize + 4) return fail("file too short");
  for (int i = 0; i < 4; i++)
    if (b[i] != (uint8_t)kMagic[i]) return fail("bad magic");
  if (b[4] != kVersion) return fail("unsupported version");
  const size_t crcAt = len - 4;
  if (rd32(b + crcAt) != crc32(b, crcAt)) return fail("bad checksum");

  out = Program();
  out.globals = rd16(b + 6);
  out.nLists = b[8];
  out.nFunctions = b[9];
  out.nHandlers = b[10];
  out.nStrings = b[11];
  out.codeLen = rd16(b + 12);
  size_t o = kHeaderSize;
  if (o + (size_t)out.nLists * 2 + out.nFunctions * 4 + out.nHandlers * 3 > crcAt) return fail("truncated file");
  for (int i = 0; i < out.nLists; i++, o += 2) out.listCap[i] = rd16(b + o);
  for (int i = 0; i < out.nFunctions; i++, o += 4)
    out.functions[i] = FunctionInfo{rd16(b + o), b[o + 2], b[o + 3]};
  for (int i = 0; i < out.nHandlers; i++, o += 3) out.handlers[i] = HandlerInfo{b[o], b[o + 1], b[o + 2]};
  for (int i = 0; i < out.nStrings; i++) {
    if (o + 1 > crcAt) return fail("truncated file");
    uint8_t n = b[o++];
    if (o + n > crcAt) return fail("truncated file");
    out.strings[i] = StringRef{b + o, n};
    o += n;
  }
  if (o + out.codeLen != crcAt) return fail("code length mismatch");
  out.code = b + o;
  return verify(out, err);
}

const char* stateName(State s) {
  switch (s) {
    case State::Idle: return "idle";
    case State::Running: return "running";
    case State::Stopped: return "stopped";
    case State::Error: return "error";
  }
  return "?";
}

const char* errorName(Error e) {
  switch (e) {
    case Error::None: return "-";
    case Error::StackOverflow: return "STACK_OVERFLOW";
    case Error::StackUnderflow: return "STACK_UNDERFLOW";
    case Error::CallDepth: return "CALL_DEPTH";
    case Error::BadOpcode: return "BAD_OPCODE";
  }
  return "?";
}

// ------------------------------------------------------------------- VM

VM::VM(const Program& program, Host& host, uint32_t seed) : program_(program), host_(host), seed_(seed) {
  memset(globals_, 0, sizeof(globals_));
  memset(listData_, 0, sizeof(listData_));
  memset(listLength_, 0, sizeof(listLength_));
  memset(listOffset_, 0, sizeof(listOffset_));
  memset(threads_, 0, sizeof(threads_));
  uint32_t total = 0;
  for (int i = 0; i < program.nLists; i++) {
    listOffset_[i] = (uint16_t)total;
    total += program.listCap[i];
  }
  for (auto& t : threads_) t.handler = -1;
}

void VM::start(uint32_t nowMs) {
  memset(globals_, 0, sizeof(globals_));
  memset(listData_, 0, sizeof(listData_));
  memset(listLength_, 0, sizeof(listLength_));
  for (auto& t : threads_) t.active = false;
  // MurmurHash3 fmix32 – must match mixSeed() in shared/robovm/src/vm.ts.
  uint32_t h = seed_;
  h ^= h >> 16;
  h *= 0x85ebca6bu;
  h ^= h >> 13;
  h *= 0xc2b2ae35u;
  h ^= h >> 16;
  rng_ = h ? h : 1;
  startMs_ = nowMs;
  now_ = nowMs;
  error_ = Error::None;
  state_ = State::Running;
  emit(Event::Start, 0, 0);
}

void VM::stop() {
  if (state_ != State::Running) return;
  state_ = State::Stopped;
  halt();
}

void VM::emit(Event event, uint8_t param, float value) {
  if (state_ != State::Running) return;
  for (int h = 0; h < program_.nHandlers; h++) {
    const HandlerInfo& hi = program_.handlers[h];
    if (hi.event == (uint8_t)event && (event == Event::Start || hi.param == param)) startThread(h, value);
  }
}

uint8_t VM::activeThreads() const {
  uint8_t n = 0;
  for (const auto& t : threads_) n += t.active ? 1 : 0;
  return n;
}

void VM::tick(uint32_t nowMs) {
  if (state_ != State::Running) return;
  now_ = nowMs;
  for (auto& t : threads_) {
    if (!t.active) continue;
    if (t.sleeping) {
      if ((int32_t)(now_ - t.wakeAt) < 0) continue;
      t.sleeping = false;
    }
    run(t);
    if (state_ != State::Running) return;
  }
}

void VM::halt() {
  for (auto& t : threads_) t.active = false;
  host_.onStop();
}

void VM::fail(Error e, const Thread& t) {
  state_ = State::Error;
  error_ = e;
  errFunc_ = t.func;
  errPc_ = (uint16_t)t.pc;
  halt();
}

void VM::startThread(int handler, float value) {
  Thread* t = nullptr;
  for (auto& x : threads_)
    if (x.active && x.handler == handler) {
      t = &x;
      break;
    }
  if (!t)
    for (auto& x : threads_)
      if (!x.active) {
        t = &x;
        break;
      }
  if (!t) return;  // no free thread: event dropped
  const HandlerInfo& h = program_.handlers[handler];
  const FunctionInfo& f = program_.functions[h.func];
  t->active = true;
  t->handler = handler;
  t->func = h.func;
  t->pc = f.address;
  t->fp = 0;
  t->depth = 0;
  t->sleeping = false;
  for (int i = 0; i < f.nlocals; i++) t->stack[i] = 0;
  if (f.nargs == 1) t->stack[0] = (float)num(value);
  t->sp = f.nlocals;
}

uint32_t VM::nextRandom() {
  uint32_t x = rng_;
  x ^= x << 13;
  x ^= x >> 17;
  x ^= x << 5;
  rng_ = x;
  return x;
}

float VM::native(Native id, const float* a) {
  double r;
  switch (id) {
    case Native::TimeMs:
      return (float)(uint32_t)(now_ - startMs_);
    case Native::MathRandom: {
      double lo = std::floor((double)a[0]);
      double hi = std::floor((double)a[1]);
      if (lo > hi) {
        double tmp = lo;
        lo = hi;
        hi = tmp;
      }
      double range = hi - lo + 1;
      r = lo + std::fmod((double)nextRandom(), range);
      break;
    }
    case Native::MathAbs: r = std::fabs((double)a[0]); break;
    case Native::MathSqrt: r = a[0] < 0 ? 0.0 : std::sqrt((double)a[0]); break;
    case Native::MathSin: r = std::sin((double)a[0] * kDeg); break;
    case Native::MathCos: r = std::cos((double)a[0] * kDeg); break;
    case Native::MathAtan2: r = std::atan2((double)a[0], (double)a[1]) / kDeg; break;
    case Native::MathRound: r = std::floor((double)a[0] + 0.5); break;
    case Native::MathFloor: r = std::floor((double)a[0]); break;
    case Native::MathMin: r = jsMin(a[0], a[1]); break;
    case Native::MathMax: r = jsMax(a[0], a[1]); break;
    default:
      return host_.call(id, a, kNativeArgc[(uint8_t)id]);
  }
  return (float)r;
}

void VM::run(Thread& t) {
  const uint8_t* code = program_.code;
  const FunctionInfo* fns = program_.functions;
  float* s = t.stack;
  const int max = kStackSize;

  for (int budget = kSlice; budget > 0; budget--) {
    const int base = t.fp + fns[t.func].nlocals;
    auto need = [&](int n) {
      if (t.sp - n < base) {
        fail(Error::StackUnderflow, t);
        return false;
      }
      return true;
    };
    auto room = [&](int n) {
      if (t.sp + n > max) {
        fail(Error::StackOverflow, t);
        return false;
      }
      return true;
    };
    const int opPc = t.pc;
    const uint8_t opc = code[t.pc++];
    switch ((Op)opc) {
      case Op::NOP: break;
      case Op::HALT: t.active = false; return;
      case Op::STOP_ALL: stop(); return;
      case Op::YIELD: return;
      case Op::WAIT: {
        if (!need(1)) return;
        double ms = std::floor((double)s[--t.sp]);
        if (ms > 0) {
          t.sleeping = true;
          t.wakeAt = now_ + (uint32_t)(ms < 2147483647.0 ? ms : 2147483647.0);
        }
        return;
      }
      case Op::PUSH_I8:
        if (!room(1)) return;
        s[t.sp++] = (float)(int8_t)code[t.pc];
        t.pc += 1;
        break;
      case Op::PUSH_I16:
        if (!room(1)) return;
        s[t.sp++] = (float)(int16_t)rd16(code + t.pc);
        t.pc += 2;
        break;
      case Op::PUSH_F32: {
        if (!room(1)) return;
        uint32_t bits = rd32(code + t.pc);
        float f;
        memcpy(&f, &bits, 4);
        s[t.sp++] = f;
        t.pc += 4;
        break;
      }
      case Op::POP:
        if (!need(1)) return;
        t.sp--;
        break;
      case Op::DUP:
        if (!need(1) || !room(1)) return;
        s[t.sp] = s[t.sp - 1];
        t.sp++;
        break;
      case Op::LOAD_G:
        if (!room(1)) return;
        s[t.sp++] = globals_[code[t.pc++]];
        break;
      case Op::STORE_G:
        if (!need(1)) return;
        globals_[code[t.pc++]] = s[--t.sp];
        break;
      case Op::LOAD_L:
        if (!room(1)) return;
        s[t.sp++] = s[t.fp + code[t.pc++]];
        break;
      case Op::STORE_L:
        if (!need(1)) return;
        s[t.fp + code[t.pc++]] = s[--t.sp];
        break;
      case Op::LIST_GET: {
        if (!need(1)) return;
        uint8_t l = code[t.pc++];
        double i = std::floor((double)s[t.sp - 1]);
        s[t.sp - 1] = (i >= 1 && i <= listLength_[l]) ? listData_[listOffset_[l] + (int)i - 1] : 0.0f;
        break;
      }
      case Op::LIST_SET: {
        if (!need(2)) return;
        uint8_t l = code[t.pc++];
        float v = s[--t.sp];
        double i = std::floor((double)s[--t.sp]);
        if (i >= 1 && i <= listLength_[l]) listData_[listOffset_[l] + (int)i - 1] = v;
        break;
      }
      case Op::LIST_LEN:
        if (!room(1)) return;
        s[t.sp++] = (float)listLength_[code[t.pc++]];
        break;
      case Op::LIST_ADD: {
        if (!need(1)) return;
        uint8_t l = code[t.pc++];
        float v = s[--t.sp];
        if (listLength_[l] < program_.listCap[l]) listData_[listOffset_[l] + listLength_[l]++] = v;
        break;
      }
      case Op::LIST_CLEAR: listLength_[code[t.pc++]] = 0; break;
      case Op::NEG:
        if (!need(1)) return;
        s[t.sp - 1] = -s[t.sp - 1];
        break;
      case Op::NOT:
        if (!need(1)) return;
        s[t.sp - 1] = s[t.sp - 1] == 0 ? 1.0f : 0.0f;
        break;
      case Op::ADD: case Op::SUB: case Op::MUL: case Op::DIV: case Op::MOD:
      case Op::EQ: case Op::NE: case Op::LT: case Op::LE: case Op::GT: case Op::GE:
      case Op::AND: case Op::OR: {
        if (!need(2)) return;
        double b = s[--t.sp];
        double a = s[t.sp - 1];
        s[t.sp - 1] = (float)num(binary((Op)opc, a, b));
        break;
      }
      case Op::JMP: t.pc = rd16(code + t.pc); break;
      case Op::JZ:
      case Op::JNZ: {
        if (!need(1)) return;
        int target = rd16(code + t.pc);
        float v = s[--t.sp];
        t.pc = ((v == 0) == ((Op)opc == Op::JZ)) ? target : t.pc + 2;
        break;
      }
      case Op::CALL: {
        uint8_t fi = code[t.pc++];
        const FunctionInfo& f = fns[fi];
        if (!need(f.nargs)) return;
        if (t.depth >= kCallDepth) {
          t.pc = opPc;
          fail(Error::CallDepth, t);
          return;
        }
        int fp = t.sp - f.nargs;
        if (fp + f.nlocals > max) {
          fail(Error::StackOverflow, t);
          return;
        }
        for (int i = t.sp; i < fp + f.nlocals; i++) s[i] = 0;
        int fr = t.depth * 3;
        t.frames[fr] = t.pc;
        t.frames[fr + 1] = t.fp;
        t.frames[fr + 2] = t.func;
        t.depth++;
        t.fp = fp;
        t.sp = fp + f.nlocals;
        t.func = fi;
        t.pc = f.address;
        break;
      }
      case Op::RET: {
        if (!need(1)) return;
        float v = s[--t.sp];
        if (t.depth == 0) {
          t.active = false;
          return;
        }
        t.depth--;
        int fr = t.depth * 3;
        t.sp = t.fp;
        t.pc = t.frames[fr];
        t.fp = t.frames[fr + 1];
        t.func = (uint8_t)t.frames[fr + 2];
        s[t.sp++] = v;
        break;
      }
      case Op::NATIVE: {
        uint8_t id = code[t.pc++];
        int argc = kNativeArgc[id];
        if (!need(argc)) return;
        t.sp -= argc;
        float r = native((Native)id, s + t.sp);
        if (state_ != State::Running) return;  // host may stop the VM
        if (kNativeReturns[id]) {
          if (!room(1)) return;
          s[t.sp++] = (float)num(r);
        }
        break;
      }
      case Op::BROADCAST: emit(Event::Message, code[t.pc++], 0); break;
      default:
        t.pc = opPc;
        fail(Error::BadOpcode, t);
        return;
    }
    if (!t.active) return;
  }
}

}  // namespace robovm
