// Local configuration page (Polish UI), served in AP and STA mode.
#pragma once
#include <pgmspace.h>

static const char kIndexHtml[] PROGMEM = R"HTML(<!doctype html>
<html lang="pl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>RoboMaker – robot</title>
<style>
body{font-family:system-ui,sans-serif;margin:0;background:#f2f5f9;color:#1d2733}
main{max-width:480px;margin:0 auto;padding:12px}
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
<div class="card prog"><h2>Wgrany program</h2><div id="pg" class="hint">…</div></div>
<div class="card" id="pair" style="display:none">
<h2>Parowanie z kontem</h2><div class="code" id="code">---</div>
<div class="hint">Wpisz ten kod na stronie RoboMaker Studio → Roboty</div></div>
<a class="big" id="panelLink" href="/panel" style="display:none">🎛 Panel sterowania</a>
<a class="big" href="/diag" style="background:#e3e8ef;color:#223;font-size:17px;padding:12px">🔧 Czujniki i test</a>
<div class="card"><h2>Status</h2><table id="st"></table></div>
<div class="card"><h2>WiFi</h2>
<div id="nets"></div>
<button class="sec" onclick="scan()">Szukaj sieci</button>
<input id="ssid" placeholder="Nazwa sieci (SSID)" autocapitalize="none">
<input id="pass" type="password" placeholder="Hasło">
<button onclick="save()">Zapisz i połącz</button>
<button class="red" onclick="forget()">Zapomnij WiFi</button>
<div id="msg" class="hint"></div></div>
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
 $('pair').style.display=c.state=='unpaired'?'block':'none';$('code').textContent=c.code||'---';
 let h='';
 h+=row('WiFi',w.connected?'<span class="ok">'+esc(w.ssid)+'</span> ('+w.ip+', '+w.rssi+' dBm)':(w.ap?'tryb konfiguracji: '+esc(w.apName):'łączenie…'));
 h+=row('Chmura',cs[c.state]||c.state)+(c.state=='paired'?row('Robot',esc(c.name||'-')):'');
 if(c.error)h+=row('Błąd','<span class="err">'+esc(c.error)+'</span>');
 if(c.notice)h+=row('Uwaga',esc(c.notice));
 const vs={running:['działa','ok'],stopped:['zatrzymany','warn'],idle:['czeka','warn'],error:['błąd: '+s.vm.error,'bad'],none:['nie działa','warn']}[s.vm.state]||[s.vm.state,'warn'];
 const rb=s.robot.state=='connected'?['robot połączony','ok']:['robot niepołączony','warn'];
 $('pg').className='';
 $('pg').innerHTML=p.loaded?'<div class="t">'+esc(p.title||p.id)+'</div><div class="v">wersja '+p.revision+(p.downloadedAt?' · wgrano '+new Date(p.downloadedAt*1000).toLocaleString('pl-PL',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):'')+'</div>'
  +'<span class="pill '+vs[1]+'">'+vs[0]+'</span><span class="pill '+rb[1]+'">'+rb[0]+'</span>'
  :'<div class="hint">Brak programu – w RoboMaker Studio otwórz projekt i kliknij „📤 Wgraj na robota”.</div>';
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
