// =========================================================================
// HTML del panel local (adaptado del dashboard de WALLESCLAVO2).
// Cambios: todas las acciones son POST con HTTP Basic (usuario "admin" y la
// contraseña admin del equipo, guardada en sessionStorage del navegador);
// en modo esclavo el panel es solo lectura salvo Wi-Fi/configuración; la
// carga de firmware va por fetch() para poder mandar la cabecera de auth.
// =========================================================================
#pragma once

#include <pgmspace.h>

static const char INDEX_HTML[] PROGMEM = R"rawliteral(
<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>PINTU EV - Estación EVSE</title>
<style>
:root{--bg-gradient:linear-gradient(135deg,#090d16 0%,#05070c 100%);--card-bg:rgba(19,27,46,.75);--card-border:rgba(56,189,248,.15);--accent-cyan:#38bdf8;--accent-glow:rgba(56,189,248,.35);--green-active:#10b981;--red-stop:#ef4444;--text-main:#f8fafc;--text-muted:#94a3b8}
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;background:var(--bg-gradient);color:var(--text-main);min-height:100vh;padding:20px 12px;display:flex;justify-content:center}
.container{width:100%;max-width:440px}
.header{text-align:center;margin-bottom:20px;display:flex;flex-direction:column;align-items:center}
.logo-wrapper{width:95px;height:95px;background:radial-gradient(circle at 50% 40%,#2a3447 0%,#0d131f 70%,#080c14 100%);border-radius:50%;display:flex;align-items:center;justify-content:center;border:1px solid rgba(255,255,255,.12);box-shadow:0 12px 30px rgba(0,0,0,.8),inset 0 1px 2px rgba(255,255,255,.2);margin-bottom:10px}
.brand-name{font-size:22px;font-weight:900;letter-spacing:2px}
.brand-sub{font-size:10px;font-weight:800;color:var(--accent-cyan);letter-spacing:3px;margin-top:2px}
.mode-badge{margin-top:8px;padding:4px 12px;border-radius:12px;font-size:10px;font-weight:800;letter-spacing:1px;background:rgba(56,189,248,.15);border:1px solid var(--accent-cyan);color:var(--accent-cyan)}
.card{background:var(--card-bg);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);border:1px solid var(--card-border);border-radius:20px;padding:18px;margin-bottom:16px;box-shadow:0 15px 35px rgba(0,0,0,.4)}
.status-header{display:flex;justify-content:space-between;align-items:center;margin-bottom:14px}
.status-pill{padding:6px 14px;border-radius:20px;font-size:11px;font-weight:800;letter-spacing:1px;text-transform:uppercase;text-align:center}
.status-charging{background:rgba(16,185,129,.15);color:var(--green-active);border:1px solid var(--green-active);animation:pulseGlow 2s infinite}
.status-standby{background:rgba(234,179,8,.15);color:#eab308;border:1px solid #eab308}
.status-stopped{background:rgba(239,68,68,.15);color:var(--red-stop);border:1px solid var(--red-stop)}
@keyframes pulseGlow{0%{box-shadow:0 0 5px rgba(16,185,129,.2)}50%{box-shadow:0 0 18px rgba(16,185,129,.6)}100%{box-shadow:0 0 5px rgba(16,185,129,.2)}}
.pzem-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:10px;margin-top:8px}
.metric-card{background:rgba(0,0,0,.25);border:1px solid rgba(255,255,255,.05);border-radius:14px;padding:12px;text-align:center}
.metric-val{font-size:24px;font-weight:800;color:#fff;margin-top:2px}
.metric-unit{font-size:13px;color:var(--accent-cyan);font-weight:600}
.metric-lbl{font-size:10px;color:var(--text-muted);text-transform:uppercase;letter-spacing:1px}
.section-label{font-size:11px;font-weight:700;color:var(--text-muted);letter-spacing:1px;margin-bottom:10px;text-transform:uppercase}
.amp-grid{display:grid;grid-template-columns:repeat(5,1fr);gap:8px;margin-bottom:14px}
.btn-amp{background:rgba(255,255,255,.04);border:1px solid var(--card-border);color:var(--text-main);padding:12px 0;border-radius:12px;font-size:12px;font-weight:800;cursor:pointer}
.btn-amp.active{background:var(--accent-cyan);color:#090d16;border-color:var(--accent-cyan);box-shadow:0 0 18px var(--accent-glow)}
.btn-power{width:100%;padding:15px;border-radius:14px;border:none;font-size:15px;font-weight:800;cursor:pointer;letter-spacing:1px}
.btn-power.start{background:linear-gradient(135deg,#10b981 0%,#059669 100%);color:#fff}
.btn-power.stop{background:linear-gradient(135deg,#ef4444 0%,#dc2626 100%);color:#fff}
input,select{width:100%;padding:11px;border-radius:10px;border:1px solid var(--card-border);background:rgba(0,0,0,.3);color:var(--text-main);font-size:13px;margin-top:4px;margin-bottom:10px}
.info-row{display:flex;justify-content:space-between;font-size:12px;margin-bottom:6px}
.info-lbl{color:var(--text-muted)}
.info-val{font-weight:700}
.btn-save{background:var(--accent-cyan);color:#000;border:none;padding:12px;font-weight:800;border-radius:10px;width:100%;cursor:pointer}
.btn-red{background:#ef4444;color:#fff;border:none;padding:10px;font-weight:800;border-radius:10px;width:100%;cursor:pointer;margin-top:8px}
.btn-scan{background:rgba(255,255,255,.08);color:#fff;border:none;padding:10px;font-weight:700;border-radius:10px;width:100%;margin-bottom:8px;cursor:pointer}
.footer{text-align:center;font-size:10px;color:var(--text-muted);letter-spacing:2px;margin-top:10px}
.footer a{color:var(--accent-cyan)}
.chart-container{display:flex;align-items:flex-end;height:120px;gap:4px;padding-bottom:5px;border-bottom:1px solid rgba(255,255,255,.1);margin-top:5px}
.bar-wrapper{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%}
.bar{width:100%;max-width:25px;background:linear-gradient(180deg,var(--accent-cyan) 0%,#0284c7 100%);border-radius:4px 4px 0 0;transition:height .6s ease;min-height:2px}
.bar-lbl{font-size:9px;color:var(--text-muted);margin-top:6px}
.bar-val{font-size:9px;font-weight:800;margin-bottom:4px;color:#fff}
.input-group{display:flex;gap:8px;margin-bottom:14px}
.input-group input{margin-bottom:0}
.input-group button{width:auto;padding:0 18px}
.notice{font-size:12px;color:#eab308;text-align:center;padding:10px;background:rgba(234,179,8,.1);border:1px solid rgba(234,179,8,.4);border-radius:10px;margin-bottom:8px}
.alert{color:#ef4444;background:rgba(239,68,68,.1);border-color:rgba(239,68,68,.4)}
</style>
</head>
<body>
<div class="container">
  <div class="header">
    <div class="logo-wrapper">
      <svg viewBox="0 0 100 100" style="width:65px;height:65px;">
        <defs>
          <linearGradient id="pMetal" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#cbd5e1"/><stop offset="50%" stop-color="#64748b"/><stop offset="100%" stop-color="#1e293b"/></linearGradient>
          <linearGradient id="boltCyan" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#ffffff"/><stop offset="40%" stop-color="#38bdf8"/><stop offset="100%" stop-color="#0284c7"/></linearGradient>
        </defs>
        <path d="M 32 20 H 62 C 76 20, 76 52, 62 52 H 48 V 80 H 32 Z" fill="url(#pMetal)"/>
        <path d="M 48 31 H 58 C 64 31, 64 41, 58 41 H 48 Z" fill="#0d131f"/>
        <path d="M 58 14 L 43 42 H 52 L 40 74 L 57 44 H 48 Z" fill="url(#boltCyan)"/>
      </svg>
    </div>
    <div class="brand-name">PINTU EV</div>
    <div class="brand-sub">POWERED BY OHM EV</div>
    <div id="mode-badge" class="mode-badge">CARGANDO MODO...</div>
  </div>

  <div id="alerts"></div>

  <div class="card">
    <div class="status-header">
      <span class="section-label">Mediciones PZEM-004T <span id="pzem-st"></span></span>
      <div id="st-pill" class="status-pill status-standby">EN ESPERA</div>
    </div>
    <div class="pzem-grid">
      <div class="metric-card"><div class="metric-lbl">Potencia</div><div class="metric-val"><span id="val-power">0.0</span> <span class="metric-unit">kW</span></div></div>
      <div class="metric-card"><div class="metric-lbl">Corriente</div><div class="metric-val"><span id="val-curr">0.0</span> <span class="metric-unit">A</span></div></div>
      <div class="metric-card"><div class="metric-lbl">Voltaje</div><div class="metric-val"><span id="val-volt">0</span> <span class="metric-unit">V</span></div></div>
      <div class="metric-card"><div class="metric-lbl">Energía Sesión</div><div class="metric-val"><span id="val-energy">0.00</span> <span class="metric-unit">kWh</span></div></div>
      <div class="metric-card"><div class="metric-lbl">Factor de Potencia</div><div class="metric-val"><span id="val-pf">0.00</span> <span class="metric-unit">cos φ</span></div></div>
      <div class="metric-card"><div class="metric-lbl">Tiempo Cargando</div><div class="metric-val" style="font-size:20px"><span id="val-time">00:00:00</span></div></div>
    </div>
  </div>

  <div class="card">
    <div class="section-label">Contraseña administrador</div>
    <input type="password" id="admin-pass" placeholder="Requerida para cambiar cualquier ajuste">
  </div>

  <div class="card" id="card-control">
    <div class="section-label">Control de Carga (<span id="amp-assigned">--</span> A ofrecidos / tope <span id="amp-cap">--</span> A)</div>
    <div id="autonomous-controls">
      <div class="amp-grid">
        <button onclick="setAmp(8)" id="btn8" class="btn-amp">8A</button>
        <button onclick="setAmp(16)" id="btn16" class="btn-amp">16A</button>
        <button onclick="setAmp(24)" id="btn24" class="btn-amp">24A</button>
        <button onclick="setAmp(32)" id="btn32" class="btn-amp">32A</button>
        <button onclick="setAmp(40)" id="btn40" class="btn-amp">40A</button>
      </div>
      <div id="ctrl-action"></div>
    </div>
    <div id="slave-notice" class="notice" style="display:none;">Modo Esclavo (GPIO 9 al aire): la carga la comanda el Maestro LAN. Este panel es solo lectura.</div>
  </div>

  <div class="card" id="card-limits">
    <div class="section-label">Programación de Parada Automática</div>
    <div class="info-row"><span class="info-lbl">Límite por Energía (kWh):</span><span id="lbl-lim-kwh" class="info-val" style="color:var(--accent-cyan);">Sin límite</span></div>
    <div class="input-group"><input type="number" id="in-lim-kwh" placeholder="Ej: 15.5 (0 para anular)" step="0.1"><button onclick="setLimit('kwh')" class="btn-save">Fijar</button></div>
    <div class="info-row"><span class="info-lbl">Límite por Tiempo (Horas):</span><span id="lbl-lim-time" class="info-val" style="color:var(--accent-cyan);">Sin límite</span></div>
    <div class="input-group" style="margin-bottom:0;"><input type="number" id="in-lim-time" placeholder="Ej: 4.5 (0 para anular)" step="0.1"><button onclick="setLimit('horas')" class="btn-save">Fijar</button></div>
  </div>

  <div class="card">
    <div class="section-label">Historial (Últimas 10 Sesiones en kWh)</div>
    <div class="chart-container" id="history-chart"></div>
    <div class="info-row" style="margin-top:10px"><span class="info-lbl">Energía total del equipo:</span><span id="e-total" class="info-val">--</span></div>
  </div>

  <div class="card">
    <div class="section-label">Conexión a Red Wi-Fi</div>
    <div class="info-row"><span class="info-lbl">Estado Red Local:</span><span id="wifi-st" class="info-val">Desconectado</span></div>
    <div class="info-row"><span class="info-lbl">IP Asignada:</span><span id="wifi-ip" class="info-val" style="color:var(--accent-cyan);">--</span></div>
    <div class="info-row"><span class="info-lbl">Tensión Control Pilot:</span><span id="cp-volt" class="info-val" style="color:var(--accent-cyan);">-- V</span></div>
    <button onclick="buscarWifis()" class="btn-scan" style="margin-top:8px;">BUSCAR REDES DISPONIBLES</button>
    <select id="wifi-list"><option value="">Seleccione su red...</option></select>
    <input type="password" id="home-pass" placeholder="Contraseña de la Red Wi-Fi">
    <button onclick="guardarHomeWifi()" class="btn-save">CONECTAR A MI RED WI-FI</button>
    <button onclick="borrarWifi()" class="btn-red">OLVIDAR RED WI-FI (MODO AP)</button>
  </div>

  <div class="card">
    <div class="section-label">Actualización de Software (OTA local)</div>
    <input type="file" id="fw-file" accept=".bin" style="margin-bottom:10px;">
    <button onclick="subirFirmware()" class="btn-save" style="background:#eab308;color:#000;">ACTUALIZAR FIRMWARE (.BIN)</button>
    <div id="fw-msg" class="info-row" style="margin-top:8px"></div>
  </div>
  <div class="footer">PINTU EV • FW <span id="fw">--</span> • <a href="/setup">Configuración</a></div>
</div>
<script>
const $=id=>document.getElementById(id);
try{$('admin-pass').value=sessionStorage.getItem('pe_admin')||'';}catch(e){}
function authHdr(){let p=$('admin-pass').value;try{sessionStorage.setItem('pe_admin',p);}catch(e){}return{'Authorization':'Basic '+btoa('admin:'+p)};}
function post(url,params){
  let h=authHdr();h['Content-Type']='application/x-www-form-urlencoded';
  return fetch(url,{method:'POST',headers:h,body:new URLSearchParams(params||{})}).then(r=>{
    return r.text().then(t=>{if(r.status==401)alert('Contraseña admin incorrecta');else if(!r.ok)alert(t);return t;});});
}
function fmtT(s){let h=Math.floor(s/3600),m=Math.floor(s%3600/60),x=s%60;return[h,m,x].map(v=>String(v).padStart(2,'0')).join(':');}
function updateDashboard(){
  fetch('/api').then(r=>r.json()).then(d=>{
    $('val-power').innerText=(d.potencia/1000).toFixed(2);
    $('val-curr').innerText=d.corriente.toFixed(1);
    $('val-volt').innerText=Math.round(d.voltaje);
    $('val-energy').innerText=(d.energiaSesionWh/1000).toFixed(2);
    $('val-pf').innerText=d.factorPotencia.toFixed(2);
    $('val-time').innerText=fmtT(d.tSesion);
    $('cp-volt').innerText=d.voltajeCP.toFixed(1)+' V';
    $('amp-assigned').innerText=(d.ampAplicadaDa/10).toFixed(1);
    $('amp-cap').innerText=(d.topeHwDa/10).toFixed(0);
    $('pzem-st').innerText=d.pzemOk?'':'(ESTIMADO)';
    $('e-total').innerText=(d.energiaTotalWh/1000).toFixed(2)+' kWh';
    $('fw').innerText=d.fw;
    let al='';
    const ind=d.rol==='individual';
    if(!ind&&!d.modoAutonomo&&!d.provisionado)al+='<div class="notice alert">Cargador SIN PROVISIONAR (falta ID o clave LAN). No cargará en modo esclavo. Ver Configuración.</div>';
    if(!ind&&!d.modoAutonomo&&d.provisionado&&d.watchdog)al+='<div class="notice alert">Sin comandos válidos del Maestro: energía cortada'+(d.sesionActiva?' (sesión suspendida)':'')+'.</div>';
    if(ind&&d.servidor.estado!=='conectado')al+='<div class="notice">Servidor: '+d.servidor.estado+'. Sin servidor, al enchufar carga igual a los 20 s (no se cobra). Ver Configuración.</div>';
    if(d.rolGuardado!==d.rol)al+='<div class="notice">Modo '+d.rolGuardado+' guardado: reinicie el equipo para aplicarlo.</div>';
    if(d.pausa)al+='<div class="notice">Sesión en pausa por reparto de carga.</div>';
    if(d.ota)al+='<div class="notice">Actualización de firmware en curso…</div>';
    $('alerts').innerHTML=al;
    let badge=$('mode-badge');
    let auto=d.modoAutonomo;
    badge.innerText=ind?('MODO INDIVIDUAL • SERVIDOR '+d.servidor.estado.toUpperCase()):(auto?'MODO WALLBOX AUTÓNOMO (PIN 9 = 0V)':'MODO ESCLAVO LAN • ID #'+(d.idCargador||'?'));
    $('autonomous-controls').style.display=auto?'block':'none';
    $('card-limits').style.display=auto?'block':'none';
    $('slave-notice').style.display=auto?'none':'block';
    $('slave-notice').innerText=ind?'Modo individual: la carga la autoriza el servidor al enchufar. Este panel es solo lectura.':'Modo Esclavo (GPIO 9 al aire): la carga la comanda el Maestro LAN. Este panel es solo lectura.';
    $('wifi-st').innerText=d.wifiConectado?'CONECTADO ('+d.wifiSsid+')':'DESCONECTADO';
    $('wifi-st').style.color=d.wifiConectado?'#10b981':'#ef4444';
    $('wifi-ip').innerText=d.wifiIp;
    $('lbl-lim-kwh').innerText=d.limKwh>0?d.limKwh.toFixed(2)+' kWh':'Sin límite';
    $('lbl-lim-time').innerText=d.limHoras>0?d.limHoras.toFixed(2)+' Hrs':'Sin límite';
    let pill=$('st-pill');
    if(d.sobrecorriente){pill.innerText='FALLA: SOBRECORRIENTE';pill.className='status-pill status-stopped';}
    else if(d.estadoEvse==='FALLA'){pill.innerText='FALLA CP';pill.className='status-pill status-stopped';}
    else if(d.releCerrado){pill.innerText='CARGANDO';pill.className='status-pill status-charging';}
    else if(auto&&!d.armado&&!d.sesionActiva){pill.innerText='DETENIDO';pill.className='status-pill status-stopped';}
    else if(d.estadoEvse!=='A'){pill.innerText='CONECTADO';pill.className='status-pill status-standby';}
    else{pill.innerText='EN ESPERA';pill.className='status-pill status-standby';}
    [8,16,24,32,40].forEach(a=>{let b=$('btn'+a);if(a*10===d.ampLocalDa)b.classList.add('active');else b.classList.remove('active');});
    $('ctrl-action').innerHTML=(d.armado||d.sesionActiva)?'<button onclick="setPower(0)" class="btn-power stop">DETENER CARGA</button>':'<button onclick="setPower(1)" class="btn-power start">INICIAR CARGA</button>';
    let maxV=Math.max(...d.sesionesWh,100),html='';
    d.sesionesWh.forEach((v,i)=>{let kwh=v/1000;html+='<div class="bar-wrapper"><div class="bar-val">'+(v>0?kwh.toFixed(1):'-')+'</div><div class="bar" style="height:'+(v/maxV*100)+'%;"></div><div class="bar-lbl">#'+(i+1)+'</div></div>';});
    $('history-chart').innerHTML=html;
  }).catch(()=>{});
}
function setAmp(v){post('/setAmp',{val:v}).then(updateDashboard);}
function setPower(s){post('/setPower',{state:s}).then(updateDashboard);}
function setLimit(type){let id=type==='kwh'?'in-lim-kwh':'in-lim-time';let v=$(id).value||'0';let p={};p[type]=v;post('/setLimit',p).then(()=>{$(id).value='';updateDashboard();});}
function buscarWifis(){
  let lst=$('wifi-list');lst.innerHTML='<option>Buscando redes...</option>';
  let poll=()=>fetch('/scanWifi',{headers:authHdr()}).then(r=>{if(r.status==401){alert('Contraseña admin incorrecta');return null;}return r.json();}).then(d=>{
    if(!d)return;if(d.scanning){setTimeout(poll,1000);return;}
    lst.innerHTML='';d.redes.forEach(n=>{let o=document.createElement('option');o.value=n;o.innerText=n;lst.appendChild(o);});});
  poll();
}
function guardarHomeWifi(){let ssid=$('wifi-list').value;if(!ssid){alert('Selecciona una red');return;}post('/setHomeWifi',{ssid:ssid,pass:$('home-pass').value}).then(m=>alert(m));}
function borrarWifi(){if(confirm('¿Deseas olvidar la red Wi-Fi y reiniciar en Modo AP?'))post('/resetWifi').then(m=>alert(m));}
function subirFirmware(){
  let f=$('fw-file').files[0];if(!f){alert('Selecciona un .bin');return;}
  let fd=new FormData();fd.append('update',f,f.name);$('fw-msg').innerText='Subiendo…';
  fetch('/update',{method:'POST',headers:authHdr(),body:fd}).then(r=>r.text().then(t=>{$('fw-msg').innerText=(r.status==401?'Contraseña admin incorrecta':t);})).catch(e=>{$('fw-msg').innerText='Error: '+e;});
}
setInterval(updateDashboard,1000);updateDashboard();
</script>
</body>
</html>
)rawliteral";

static const char SETUP_HTML[] PROGMEM = R"rawliteral(
<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>PINTU EV - Configuración</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;background:#05070c;color:#f8fafc;padding:20px 12px;display:flex;justify-content:center}
.c{width:100%;max-width:440px}
.card{background:rgba(19,27,46,.75);border:1px solid rgba(56,189,248,.15);border-radius:20px;padding:18px;margin-bottom:16px}
h2{font-size:18px;margin-bottom:12px;letter-spacing:1px}
label{font-size:11px;color:#94a3b8;text-transform:uppercase;letter-spacing:1px}
input{width:100%;padding:11px;border-radius:10px;border:1px solid rgba(56,189,248,.15);background:rgba(0,0,0,.3);color:#f8fafc;font-size:13px;margin:4px 0 12px}
button{background:#38bdf8;color:#000;border:none;padding:12px;font-weight:800;border-radius:10px;width:100%;cursor:pointer;margin-top:4px}
.r{display:flex;justify-content:space-between;font-size:12px;margin-bottom:6px}
.m{color:#94a3b8}
a{color:#38bdf8;font-size:12px}
</style>
</head>
<body>
<div class="c">
  <div class="card">
    <h2>Configuración del cargador</h2>
    <div class="r"><span class="m">ID de cargador:</span><b id="s-id">--</b></div>
    <div class="r"><span class="m">Clave LAN:</span><b id="s-key">--</b></div>
    <div class="r"><span class="m">Provisionado:</span><b id="s-prov">--</b></div>
    <div class="r"><span class="m">Tope de hardware:</span><b id="s-cap">--</b></div>
    <div class="r"><span class="m">Firmware:</span><b id="s-fw">--</b></div>
    <div class="r"><span class="m">Modo:</span><b id="s-rol">--</b></div>
  </div>
  <div class="card">
    <label>Contraseña admin actual (obligatoria)</label><input type="password" id="admin">
    <label>Modo de operación</label>
    <select id="role" style="width:100%;padding:11px;border-radius:10px;border:1px solid rgba(56,189,248,.15);background:rgba(0,0,0,.3);color:#f8fafc;font-size:13px;margin:4px 0 6px">
      <option value="esclavo">Esclavo de un maestro (unidad / venta de carga)</option>
      <option value="individual">Individual: se conecta solo al servidor</option>
    </select>
    <div class="r" style="font-size:11px;color:#94a3b8;margin-bottom:12px">El cambio de modo aplica al reiniciar.</div>
    <div id="srv-box">
      <label>Servidor (modo individual)</label>
      <div class="r"><span class="m">Estado:</span><b id="s-srv">--</b></div>
      <div class="r" style="margin-bottom:8px"><span class="m">Servidor:</span><b id="s-host">--</b></div>
      <label>Sitio (lo entrega el administrador)</label><input id="srvsite" placeholder="ej. casa-perez" autocomplete="off">
      <label>Clave del servidor</label><input type="password" id="srvpass" placeholder="vacío = no cambiar" autocomplete="off">
    </div>
    <div id="lan-box">
    <label>ID de cargador (1-4)</label><input type="number" id="id" min="1" max="4">
    <label>Clave LAN (64 caracteres hex, la misma del maestro)</label><input type="password" id="key" autocomplete="off">
    </div>
    <label>Tope de corriente del hardware (A)</label><input type="number" id="cap" min="6" max="48">
    <label>Nueva contraseña del AP Wi-Fi (mín. 8)</label><input type="password" id="appass">
    <label>Nueva contraseña admin (mín. 8)</label><input type="password" id="newadmin">
    <button onclick="guardar()">GUARDAR (los campos vacíos no se cambian)</button>
    <button onclick="reiniciar()" style="background:#ef4444;color:#fff">REINICIAR EQUIPO</button>
    <div id="msg" class="r" style="margin-top:10px"></div>
  </div>
  <a href="/">&larr; Volver al panel</a>
</div>
<script>
const $=id=>document.getElementById(id);
try{$('admin').value=sessionStorage.getItem('pe_admin')||'';}catch(e){}
function hdr(){return{'Authorization':'Basic '+btoa('admin:'+$('admin').value),'Content-Type':'application/x-www-form-urlencoded'};}
let first=true;
function showBoxes(){const ind=$('role').value==='individual';$('lan-box').style.display=ind?'none':'';}
$('role').onchange=showBoxes;
function load(){fetch('/api').then(r=>r.json()).then(d=>{$('s-id').innerText=d.idCargador||'sin asignar';$('s-key').innerText=d.claveLan?'configurada':'FALTA';$('s-prov').innerText=d.provisionado?'SÍ':'NO';$('s-cap').innerText=(d.topeHwDa/10)+' A';$('s-fw').innerText=d.fw;
$('s-rol').innerText=d.rol+(d.rolGuardado!==d.rol?' (al reiniciar: '+d.rolGuardado+')':'');
$('s-srv').innerText=d.servidor.estado+(d.servidor.claveGuardada?'':' · falta la clave');$('s-host').innerText=d.servidor.host||'--';
if(first){first=false;$('role').value=d.rolGuardado;$('srvsite').value=d.servidor.sitio||'';showBoxes();}});}
function guardar(){
  let p={};
  p.role=$('role').value;
  if($('srvsite').value)p.srvsite=$('srvsite').value.trim().toLowerCase();
  if($('srvpass').value)p.srvpass=$('srvpass').value;
  if($('role').value!=='individual'){if($('id').value)p.id=$('id').value;if($('key').value)p.key=$('key').value.trim();}
  if($('cap').value)p.cap=$('cap').value;
  if($('appass').value)p.appass=$('appass').value;
  if($('newadmin').value)p.adminpass=$('newadmin').value;
  fetch('/setup',{method:'POST',headers:hdr(),body:new URLSearchParams(p)}).then(r=>r.text().then(t=>{
    $('msg').innerText=r.status==401?'Contraseña admin incorrecta':t;
    if(r.ok){try{sessionStorage.setItem('pe_admin',p.adminpass||$('admin').value);}catch(e){}$('key').value='';$('srvpass').value='';load();}}));
}
function reiniciar(){if(confirm('¿Reiniciar el cargador?'))fetch('/reboot',{method:'POST',headers:hdr()}).then(r=>r.text()).then(t=>$('msg').innerText=t);}
load();
</script>
</body>
</html>
)rawliteral";
