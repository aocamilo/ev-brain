// =========================================================================
// Panel web del maestro (PROGMEM). Estética heredada de MAESTROS31 (tema
// oscuro), contenido nuevo: estado por cargador, sesiones, MQTT, lan_key y
// configuración. Todo cambio de estado va por POST con la cabecera X-PintuEV
// (anti-CSRF); los textos que vienen de los cargadores se insertan con
// textContent (nunca innerHTML) para no abrir XSS.
// =========================================================================
#pragma once

#include <Arduino.h>

namespace master {

const char INDEX_HTML[] PROGMEM = R"rawliteral(<!DOCTYPE html>
<html lang="es"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Maestro PINTU EV</title>
<style>
:root{--bg:linear-gradient(135deg,#090d16 0%,#05070c 100%);--card:rgba(19,27,46,.75);--bd:rgba(56,189,248,.15);--cyan:#38bdf8;--green:#10b981;--red:#ef4444;--amber:#eab308;--tx:#f8fafc;--mut:#94a3b8}
*{box-sizing:border-box;margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
body{background:var(--bg);color:var(--tx);min-height:100vh;padding:20px 12px;display:flex;justify-content:center}
.c{width:100%;max-width:560px}.hd{text-align:center;margin-bottom:18px}
.bn{font-size:22px;font-weight:900;letter-spacing:2px}.bs{font-size:10px;font-weight:800;color:var(--cyan);letter-spacing:3px;margin:2px 0 10px}
.row{display:flex;gap:8px;flex-wrap:wrap;justify-content:center}
.card{background:var(--card);border:1px solid var(--bd);border-radius:20px;padding:18px;margin-bottom:16px;box-shadow:0 15px 35px rgba(0,0,0,.4)}
.pill{padding:6px 12px;border-radius:20px;font-size:10px;font-weight:800;letter-spacing:1px;text-transform:uppercase;border:1px solid}
.ok{background:rgba(16,185,129,.15);color:var(--green);border-color:var(--green)}.wa{background:rgba(234,179,8,.15);color:var(--amber);border-color:var(--amber)}
.ko{background:rgba(239,68,68,.15);color:var(--red);border-color:var(--red)}.in{background:rgba(56,189,248,.15);color:var(--cyan);border-color:var(--cyan)}
.lbl{font-size:11px;font-weight:700;color:var(--mut);letter-spacing:1px;margin-bottom:10px;text-transform:uppercase}
.grid{display:grid;grid-template-columns:repeat(2,1fr);gap:10px;margin-top:8px}
.m{background:rgba(0,0,0,.25);border:1px solid rgba(255,255,255,.05);border-radius:14px;padding:12px;text-align:center}
.mv{font-size:20px;font-weight:800}.mu{font-size:12px;color:var(--cyan);font-weight:600}.ml{font-size:10px;color:var(--mut);text-transform:uppercase;letter-spacing:1px}
select,input,textarea{width:100%;padding:11px;border-radius:10px;border:1px solid var(--bd);background:rgba(0,0,0,.4);color:var(--tx);font-size:14px;margin-bottom:10px}
textarea{font-family:monospace;font-size:11px;min-height:70px}
label.ck{display:flex;align-items:center;gap:8px;font-size:13px;margin-bottom:10px}label.ck input{width:auto;margin:0}
.btn{background:var(--cyan);color:#000;border:none;padding:12px 18px;font-weight:800;border-radius:10px;cursor:pointer;width:100%}
.go{background:linear-gradient(135deg,#10b981,#059669);color:#fff}.st{background:linear-gradient(135deg,#ef4444,#dc2626);color:#fff}
.ig{display:flex;gap:8px}.ig input{flex:1}.ig .btn{width:auto}
table{width:100%;border-collapse:collapse;font-size:11px;text-align:left}th{color:var(--cyan);padding-bottom:8px;border-bottom:1px solid rgba(255,255,255,.1)}td{padding:8px 0;border-bottom:1px solid rgba(255,255,255,.05)}
.key{font-family:monospace;font-size:12px;word-break:break-all;background:rgba(0,0,0,.4);padding:10px;border-radius:10px;user-select:all}
.kv{font-size:12px;color:var(--mut);line-height:1.7}.kv b{color:var(--tx)}.note{font-size:11px;color:var(--mut);margin-top:6px}
</style></head><body><div class="c">
<div class="hd"><div class="bn">MAESTRO PINTU EV</div><div class="bs">CENTRAL MULTI-PUNTO · FW <span id="fw"></span></div>
<div class="row"><div id="p-mqtt" class="pill ko">MQTT</div><div id="p-mode" class="pill wa">-</div><div id="p-ota" class="pill in" style="display:none"></div></div></div>

<div class="card" id="c-grid"><div class="lbl">Red eléctrica (acometida)</div>
<div class="kv" id="gkv"></div>
<table id="t-g" style="margin-top:8px"><thead><tr><th>Línea</th><th>V</th><th>A</th><th>kW</th><th>FP</th><th>Hz</th></tr></thead><tbody id="t-gl"></tbody></table>
<div class="ig" style="margin-top:10px"><select id="g-lines"><option value="0">Sin medidor (presupuesto fijo del servidor)</option><option value="2">Monofásico L1 + L2</option><option value="3">Trifásico L1 + L2 + L3</option></select><button class="btn" onclick="setGrid()">Aplicar</button></div>
<div class="note">PZEM en L1 (RX16/TX17), L2 (RX18/TX8), L3 (RX13/TX14). Si la lectura falla, el presupuesto baja al de respaldo.</div></div>

<div class="card" id="c-def" style="display:none;border-color:var(--amber)"><div class="lbl" style="color:var(--amber)">Clave de administrador por defecto</div>
<div class="note">Cambie la clave en "Administración" antes de dejar el equipo en sitio.</div></div>

<div class="card"><div class="lbl">Cargadores</div>
<table><thead><tr><th>#</th><th>Estado</th><th>A</th><th>Sesión</th><th>IP</th></tr></thead><tbody id="t-ch"></tbody></table>
<div class="note">Presupuesto: <b id="budget">-</b> A · <span id="cfgsrc"></span></div></div>

<div class="card"><div class="lbl">Detalle</div>
<select id="sel" onchange="draw()"></select>
<div class="grid">
<div class="m"><div class="ml">Potencia</div><div class="mv"><span id="pot">0</span> <span class="mu">kW</span></div></div>
<div class="m"><div class="ml">Corriente</div><div class="mv"><span id="cur">0</span> <span class="mu">A</span></div></div>
<div class="m"><div class="ml">Voltaje red</div><div class="mv"><span id="vr">0</span> <span class="mu">V</span></div></div>
<div class="m"><div class="ml">Factor potencia</div><div class="mv"><span id="pf">0</span></div></div>
<div class="m"><div class="ml">Energía sesión</div><div class="mv"><span id="es">0</span> <span class="mu">kWh</span></div></div>
<div class="m"><div class="ml">Energía total</div><div class="mv"><span id="et">0</span> <span class="mu">kWh</span></div></div>
<div class="m"><div class="ml">Piloto CP</div><div class="mv"><span id="cp">0</span> <span class="mu">V</span></div></div>
<div class="m"><div class="ml">Ofrecido / aplicado</div><div class="mv"><span id="off">0</span>/<span id="app">0</span> <span class="mu">A</span></div></div>
</div>
<div class="kv" style="margin-top:10px" id="dkv"></div>
<div id="ctl" style="margin-top:12px"></div></div>

<div class="card"><div class="lbl">Sesiones recientes</div>
<table><thead><tr><th>#</th><th>Energía</th><th>Duración</th><th>Motivo</th></tr></thead><tbody id="t-h"></tbody></table>
<div class="note" id="pend"></div></div>

<div class="card"><div class="lbl">Clave LAN (lan_key)</div><div class="key" id="lk"></div>
<div class="note">Provisionar esta clave (64 hex) en cada cargador. boot_ctr=<span id="bc"></span></div></div>

<div class="card"><div class="lbl">Servidor central (MQTT)</div>
<div class="kv" id="mkv"></div>
<input id="s-host" placeholder="Host (ej. 192.168.1.10 o broker.pintuev.com)">
<input id="s-port" type="number" placeholder="Puerto (1883 / 8883)">
<input id="s-site" placeholder="mqtt_site_id (ej. pintuley)">
<input id="s-user" placeholder="Usuario (vacío = igual al sitio)">
<input id="s-pass" type="password" placeholder="Contraseña (vacío = no cambiar)">
<label class="ck"><input type="checkbox" id="s-tls"> TLS</label>
<label class="ck"><input type="checkbox" id="s-insec"> TLS sin verificar certificado (solo pruebas)</label>
<textarea id="s-ca" placeholder="CA del broker en PEM (vacío = no cambiar)"></textarea>
<label class="ck"><input type="checkbox" id="s-clrca"> Borrar CA guardada</label>
<label class="ck"><input type="checkbox" id="s-auto"> Pedir autorización al enchufar (auto_request_on_plug)</label>
<label class="ck"><input type="checkbox" id="s-local"> Modo local/pruebas (permite iniciar cargas desde esta web)</label>
<button class="btn" onclick="saveSrv()">GUARDAR Y REINICIAR</button></div>

<div class="card"><div class="lbl">Administración</div>
<div class="ig"><input id="np" type="password" placeholder="Nueva clave admin (mín. 8)"><button class="btn" onclick="setPass()">Cambiar</button></div></div>
</div>
<script>
let D=null,first=true,ck='';
const $=i=>document.getElementById(i);
const ST={standby:'EN ESPERA',connected:'CONECTADO',charging:'CARGANDO',fault:'FALLA'};
function post(u,b){return fetch(u,{method:'POST',headers:{'X-PintuEV':'1','Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(b)}).then(r=>r.text().then(t=>{if(!r.ok)alert(t);return r.ok}))}
function td(tr,t,s){const c=document.createElement('td');c.textContent=t;if(s)c.style.cssText=s;tr.appendChild(c)}
function dur(s){const h=Math.floor(s/3600),m=Math.floor(s%3600/60);return(h?h+'h ':'')+m+'m'}
function sesTxt(x){if(!x.session)return'-';const s=x.session;return(s.phase==='stopping'?'deteniendo':(s.started?'activa':'autorizada'))+(s.origin==='local'?' (local)':'')+(s.paused?' · pausa':'')}
function refresh(){fetch('/api/status').then(r=>r.json()).then(d=>{D=d;
$('fw').textContent=d.fw;
const pm=$('p-mqtt');pm.textContent='MQTT '+d.mqtt.state;pm.className='pill '+(d.mqtt.state==='conectado'?'ok':(d.mqtt.state==='sin_configurar'?'wa':'ko'));
const pd=$('p-mode');pd.textContent=d.local_allowed?'CONTROL LOCAL HABILITADO':'SERVIDOR MANDA';pd.className='pill '+(d.local_allowed?'wa':'in');
const po=$('p-ota');po.style.display=d.ota==='inactivo'?'none':'';po.textContent='OTA '+d.ota;
$('c-def').style.display=d.admin_default?'':'none';
const BS={servidor:'fijo del servidor',medidor_acometida:'medido en la acometida',fallback_medidor_caido:'RESPALDO (medidor sin lectura)',servidor_sin_capacidad:'fijo (el servidor no informó capacidad de acometida)',fallback_sin_config:'respaldo (sin config del servidor)'};
$('budget').textContent=(d.budget_ma/1000).toFixed(1);$('cfgsrc').textContent=BS[d.budget_source]||d.budget_source;
const g=d.grid,gk=$('gkv');gk.innerHTML='';const gl=$('t-gl');gl.innerHTML='';$('t-g').style.display=g.lines?'':'none';
[['Medidor',g.lines?(g.lines===3?'trifásico':'monofásico L1+L2')+(g.fresh?' · leyendo':' · SIN LECTURA'):'no instalado'],['Total',g.lines?((g.total_w/1000).toFixed(2)+' kW / '+(g.total_va/1000).toFixed(2)+' kVA'):'-'],['Capacidad por línea',g.capacity_ma?(g.capacity_ma/1000)+' A':'no informada por el servidor'],['Recorte DLM',g.limited?'SÍ':'no']].forEach(r=>{const e=document.createElement('div');e.textContent=r[0]+': ';const b=document.createElement('b');b.textContent=r[1];if(r[0]==='Recorte DLM'&&g.limited)b.style.color='var(--amber)';e.appendChild(b);gk.appendChild(e)});
g.l.forEach((l,k)=>{const tr=document.createElement('tr');td(tr,'L'+(k+1)+(l.ok?'':' ✕'),l.ok?'':'color:var(--red)');td(tr,l.v.toFixed(0));td(tr,l.i.toFixed(1));td(tr,(l.w/1000).toFixed(2));td(tr,l.pf.toFixed(2));td(tr,l.hz.toFixed(1));gl.appendChild(tr)});
if(first)$('g-lines').value=String(g.lines);
$('lk').textContent=d.lan_key;$('bc').textContent=d.boot_ctr;
const tb=$('t-ch');tb.innerHTML='';
d.chargers.forEach(x=>{const tr=document.createElement('tr');td(tr,'#'+x.id);td(tr,x.online?(ST[x.state]||x.state)+(x.mode==='autonomous'?' (autónomo)':''):'OFFLINE',x.online?'':'color:var(--red)');td(tr,x.online?x.current_a.toFixed(1):'-');td(tr,sesTxt(x));td(tr,x.ip||'-');tb.appendChild(tr)});
const sel=$('sel');if(sel.options.length!==d.chargers.length){sel.innerHTML='';d.chargers.forEach(x=>{const o=document.createElement('option');o.value=x.id;o.textContent='Estación #'+x.id;sel.appendChild(o)})}
const th=$('t-h');th.innerHTML='';
if(!d.history.length){const tr=document.createElement('tr');td(tr,'Sin datos','color:var(--mut)');th.appendChild(tr)}
d.history.forEach(h=>{const tr=document.createElement('tr');td(tr,'#'+h.charger_id+(h.origin==='local'?' (L)':''));td(tr,(h.energy_wh/1000).toFixed(2)+' kWh','color:var(--cyan);font-weight:bold');td(tr,dur(h.seconds));td(tr,h.reason);th.appendChild(tr)});
$('pend').textContent=d.pending_finished?('Eventos finished pendientes de confirmar por el servidor: '+d.pending_finished):'';
const m=d.mqtt;$('mkv').innerHTML='';[['Estado',m.state],['Host',m.host+':'+m.port+(m.tls?' (TLS)':'')],['Sitio',m.site],['Usuario',m.user||'-'],['Contraseña',m.pass_set?'guardada':'-'],['CA',m.ca_set?'guardada':'-']].forEach(k=>{const e=document.createElement('div');e.textContent=k[0]+': ';const b=document.createElement('b');b.textContent=k[1];e.appendChild(b);$('mkv').appendChild(e)});
if(first){first=false;$('s-host').value=m.host;$('s-port').value=m.port;$('s-site').value=m.site;$('s-user').value=m.user;$('s-tls').checked=m.tls;$('s-insec').checked=m.tls_insecure;$('s-auto').checked=d.auto_request_on_plug;$('s-local').checked=d.local_mode}
draw()})}
function draw(){if(!D)return;const x=D.chargers.find(c=>c.id==$('sel').value);if(!x)return;
$('pot').textContent=(x.power_w/1000).toFixed(2);$('cur').textContent=x.current_a.toFixed(1);$('vr').textContent=Math.round(x.grid_v);$('pf').textContent=x.pf.toFixed(2);
$('es').textContent=(x.session_energy_wh/1000).toFixed(2);$('et').textContent=(x.energy_total_wh/1000).toFixed(1);$('cp').textContent=x.pilot_v.toFixed(1);
$('off').textContent=x.session?x.session.offered_a.toFixed(1):'0';$('app').textContent=x.applied_current_a.toFixed(1);
const k=$('dkv');k.innerHTML='';[['FW cargador',x.fw_version||'-'],['Modo',x.mode],['PZEM',x.flags.pzem_ok?'OK':'estimado'],['Relé',x.flags.relay_closed?'cerrado':'abierto'],['Watchdog',x.flags.watchdog?'CORTE':'ok'],['Sesión',x.session?(x.session.id+' · '+(x.session.max_a)+' A máx · cuota '+(x.session.quota_wh||'∞')+' Wh'):'-'],['Rechazos HMAC/replay',x.hmac_rejects+'/'+x.replay_rejects]].forEach(r=>{const e=document.createElement('div');e.textContent=r[0]+': ';const b=document.createElement('b');b.textContent=r[1];e.appendChild(b);k.appendChild(e)});
const key=x.id+'|'+(x.session?x.session.phase:'-')+'|'+D.local_allowed;if(key===ck)return;ck=key;const c=$('ctl');c.innerHTML='';
if(x.session&&x.session.phase==='active'){const b=document.createElement('button');b.className='btn st';b.textContent='DETENER CARGA';b.onclick=()=>post('/api/control',{id:x.id,action:'stop'}).then(refresh);c.appendChild(b)}
else if(!x.session&&D.local_allowed){const g=document.createElement('div');g.className='ig';const i=document.createElement('input');i.type='number';i.min=6;i.max=48;i.placeholder='Amperios (6-48)';i.id='amps';const b=document.createElement('button');b.className='btn go';b.textContent='INICIAR';b.onclick=()=>post('/api/control',{id:x.id,action:'start',amps:$('amps').value||16}).then(refresh);g.appendChild(i);g.appendChild(b);c.appendChild(g)}
else if(!x.session){const n=document.createElement('div');n.className='note';n.textContent='El inicio de carga se hace desde la app (servidor). Para pruebas, active "Modo local/pruebas".';c.appendChild(n)}}
function saveSrv(){const b={host:$('s-host').value,port:$('s-port').value,site:$('s-site').value,user:$('s-user').value,pass:$('s-pass').value,tls:$('s-tls').checked?1:0,tls_insecure:$('s-insec').checked?1:0,ca:$('s-ca').value,clear_ca:$('s-clrca').checked?1:0,auto_req:$('s-auto').checked?1:0,local_mode:$('s-local').checked?1:0};
post('/api/server',b).then(ok=>{if(ok)alert('Guardado. Reiniciando maestro...')})}
function setGrid(){post('/api/grid',{lines:$('g-lines').value}).then(ok=>{if(ok)refresh()})}
function setPass(){post('/api/password',{pass:$('np').value}).then(ok=>{if(ok){alert('Clave cambiada. Vuelva a ingresar.');location.reload()}})}
setInterval(refresh,1500);refresh();
</script></body></html>)rawliteral";

}  // namespace master
