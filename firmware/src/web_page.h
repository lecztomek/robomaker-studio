// Local configuration page (Polish UI), served in AP and STA mode.
#pragma once
#include <pgmspace.h>

static const char kIndexHtml[] PROGMEM = R"HTML(<!doctype html>
<html lang="pl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>RoboMaker – robot</title>
<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='14' fill='#1b6ef3'/%3E%3Cpath d='M32 9v7' stroke='#fff' stroke-width='3.5' stroke-linecap='round'/%3E%3Ccircle cx='32' cy='8' r='4' fill='#ffd479'/%3E%3Crect x='12' y='17' width='40' height='32' rx='9' fill='#fff'/%3E%3Crect x='6' y='27' width='5' height='12' rx='2.5' fill='#fff'/%3E%3Crect x='53' y='27' width='5' height='12' rx='2.5' fill='#fff'/%3E%3Ccircle cx='24' cy='31' r='5' fill='#1a2030'/%3E%3Ccircle cx='40' cy='31' r='5' fill='#1a2030'/%3E%3Ccircle cx='25.5' cy='29.5' r='1.6' fill='#fff'/%3E%3Ccircle cx='41.5' cy='29.5' r='1.6' fill='#fff'/%3E%3Crect x='24' y='40' width='16' height='3.5' rx='1.75' fill='#1a2030'/%3E%3Crect x='20' y='52' width='24' height='6' rx='3' fill='#fff' opacity='.85'/%3E%3C/svg%3E">
<link rel="apple-touch-icon" href="data:image/png;base64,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">
<style>
body{font-family:system-ui,sans-serif;margin:0;background:#f2f5f9;color:#1d2733}
main{max-width:480px;margin:0 auto;padding:12px}
@media(min-width:900px){main{max-width:1100px;padding:16px 20px}.cols{display:grid;grid-template-columns:1fr 1fr;gap:14px;align-items:start}}
h1{font-size:22px;margin:8px 0 12px}
.card{background:#fff;border-radius:12px;padding:14px;margin-bottom:12px;box-shadow:0 1px 3px #0002}
.card h2{font-size:15px;margin:0 0 8px;color:#556}
.code{font-size:44px;font-weight:700;letter-spacing:4px;text-align:center;color:#b36b00;margin:6px 0}
.hint{font-size:14px;color:#445;text-align:center}
table{width:100%;border-collapse:collapse;font-size:14px}
td{padding:4px 0;vertical-align:top}td:first-child{color:#667;width:42%}
input{width:100%;box-sizing:border-box;padding:10px;font-size:16px;margin:4px 0;border:1px solid #bcc;border-radius:8px}
button{padding:10px 14px;font-size:15px;border:0;border-radius:8px;background:#1b6ef3;color:#fff;margin:4px 4px 0 0}
button.sec{background:#e3e8ef;color:#223}button.red{background:#d33}
.net{display:flex;justify-content:space-between;padding:8px;border-bottom:1px solid #eef;cursor:pointer}
.big{display:block;text-align:center;font-size:20px;font-weight:600;padding:18px;margin-bottom:12px;border-radius:12px;background:#1b6ef3;color:#fff;text-decoration:none;box-shadow:0 1px 3px #0002}
.prog .t{font-size:22px;font-weight:700;margin:2px 0}.prog .v{font-size:15px;color:#445}
.pill{display:inline-block;font-size:13px;padding:2px 10px;border-radius:99px;background:#e3e8ef;margin:6px 6px 0 0}
.pill.ok{background:#dcf5e3}.pill.warn{background:#fff1cc}.pill.bad{background:#fde0e0}
.err{color:#c22}.ok{color:#176f2c}footer{text-align:center;font-size:12px;color:#889;margin:12px 0}
</style></head><body><main>
<h1>🤖 RoboMaker – robot</h1>
<div class="cols"><div>
<div class="card prog"><h2>Wgrany program</h2><div id="pg" class="hint">…</div></div>
<div class="card" id="pair" style="display:none">
<h2 id="pairH">Parowanie z kontem</h2><div class="code" id="code">---</div>
<div class="hint" id="pairHint">Wpisz ten kod na stronie RoboMaker Studio → Roboty</div></div>
<a class="big" id="panelLink" href="/panel" style="display:none">🎛 Panel sterowania</a>
<a class="big" href="/diag" style="background:#e3e8ef;color:#223;font-size:17px;padding:12px">🔧 Czujniki i test</a>
</div><div>
<div class="card"><h2>Status</h2><table id="st"></table></div>
<div class="card"><h2>WiFi</h2>
<div id="nets"></div>
<button class="sec" onclick="scan()">Szukaj sieci</button>
<input id="ssid" placeholder="Nazwa sieci (SSID)" autocapitalize="none">
<input id="pass" type="password" placeholder="Hasło">
<button onclick="save()">Zapisz i połącz</button>
<button class="red" onclick="forget()">Zapomnij WiFi</button>
<div id="msg" class="hint"></div></div>
</div></div>
<footer id="fw"></footer>
</main><script>
const $=id=>document.getElementById(id);
const cs={offline:'brak połączenia',connecting:'łączenie…',unpaired:'niesparowany',paired:'połączono z kontem',error:'błąd'};
function row(k,v){return '<tr><td>'+k+'</td><td>'+v+'</td></tr>'}
function esc(s){return String(s).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]))}
async function refresh(){
 try{const s=await (await fetch('/api/status')).json();
 const w=s.wifi,c=s.cloud,p=s.project;
 $('panelLink').style.display=p.hasPanel?'block':'none';
 $('pair').style.display=c.code?'block':'none';$('code').textContent=c.code||'---';
 const pd=c.state=='paired';$('pairH').textContent=pd?'Kod dla kolejnej osoby':'Parowanie z kontem';
 $('pairHint').textContent=pd?'Ktoś jeszcze chce używać tego robota? Niech wpisze ten kod na stronie RoboMaker Studio → 🤖 Roboty (kod zmienia się co kilkanaście minut).':'Wpisz ten kod na stronie RoboMaker Studio → 🤖 Roboty';
 let h='';
 h+=row('WiFi',w.connected?'<span class="ok">'+esc(w.ssid)+'</span> ('+w.ip+', '+w.rssi+' dBm)':(w.ap?'tryb konfiguracji: '+esc(w.apName):'łączenie…'));
 h+=row('Chmura',cs[c.state]||c.state)+(c.state=='paired'?row('Robot',esc(c.name||'-')):'');
 if(c.error)h+=row('Błąd','<span class="err">'+esc(c.error)+'</span>');
 if(c.notice)h+=row('Uwaga',esc(c.notice));
 const vs={running:['działa','ok'],stopped:['zatrzymany','warn'],waiting:['czeka na robota','warn'],idle:['czeka','warn'],error:['błąd: '+s.vm.error,'bad'],none:['nie działa','warn']}[s.vm.state]||[s.vm.state,'warn'];
 const rb=s.robot.state=='connected'?['robot połączony','ok']:['robot niepołączony','warn'];
 $('pg').className='';
 $('pg').innerHTML=p.loaded?'<div class="t">'+esc(p.title||p.id)+'</div><div class="v">wersja '+p.revision+(p.downloadedAt?' · wgrano '+new Date(p.downloadedAt*1000).toLocaleString('pl-PL',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):'')+'</div>'
  +'<span class="pill '+vs[1]+'">'+vs[0]+'</span><span class="pill '+rb[1]+'">'+rb[0]+'</span>'
  :'<div class="hint">Brak programu – w RoboMaker Studio otwórz projekt i w zakładce „🤖 Robot” kliknij „📤 Wgraj”.</div>';
 if(p.loaded)h+=row('Program',p.size+' B');
 h+=row('Robot (BLE)',({idle:'szukam…',scanning:'szukam…',connecting:'łączę…',connected:'połączony'})[s.robot.state]||s.robot.state);
 const pn=Object.entries(s.panel||{});if(pn.length)h+=row('Panel',pn.map(e=>e[0]+'='+e[1]).join(', '));
 $('st').innerHTML=h;$('fw').textContent='Oprogramowanie ESP '+s.fw+' · '+s.mac;
 }catch(e){}
}
async function scan(){
 $('nets').innerHTML='<div class="hint">Szukam sieci…</div>';
 for(let i=0;i<15;i++){const r=await (await fetch('/api/scan')).json();
  if(!r.scanning){$('nets').innerHTML=r.networks.map(n=>'<div class="net" data-s="'+esc(n.ssid)+'"><span>'+esc(n.ssid)+(n.open?'':' 🔒')+'</span><span>'+n.rssi+' dBm</span></div>').join('')||'<div class="hint">Nie znaleziono sieci</div>';
   document.querySelectorAll('.net').forEach(d=>d.onclick=()=>{$('ssid').value=d.dataset.s;$('pass').focus()});return}
  await new Promise(r=>setTimeout(r,1000))}
}
async function save(){
 const b=new URLSearchParams({ssid:$('ssid').value,pass:$('pass').value});
 await fetch('/api/wifi',{method:'POST',body:b});
 $('msg').textContent='Zapisano. Robot łączy się z siecią – jeśli to konfiguracja przez WiFi robota, połącz się z własną siecią i otwórz http://robomaker.local';
}
async function forget(){if(confirm('Zapomnieć WiFi?')){await fetch('/api/forget',{method:'POST'});$('msg').textContent='WiFi zapomniane. Połącz się z siecią RoboMaker-XXXX.'}}
refresh();setInterval(refresh,3000);scan();
</script></body></html>)HTML";
