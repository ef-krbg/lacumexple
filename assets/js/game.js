/* Lacumexple – game logic */
'use strict';
/* ================= SETTINGS ================= */
let settings = {lang:'en', sound:true, volume:.7, currency:'EUR'};
let storedSettings = null;
try { storedSettings = JSON.parse(localStorage.getItem('lacumexple-settings') || localStorage.getItem('fillup-settings')) } catch(e){}
if (storedSettings) Object.assign(settings, storedSettings);
else {
  // First start: use the phone's system language if the game supports it
  const langs = (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || 'en']);
  for (const l of langs){ const c = String(l).toLowerCase().split(/[-_]/)[0]; if (I18N[c]) { settings.lang = c; break } }
}
if (!I18N[settings.lang]) settings.lang = 'en';
function saveSettings(){ try { localStorage.setItem('lacumexple-settings', JSON.stringify(settings)) } catch(e){} }
function t(k, v){ let s = I18N[settings.lang][k] ?? I18N.en[k] ?? k; if (v && typeof s === 'string') for (const x in v) s = s.split('{'+x+'}').join(v[x]); return s }

/* ================= SOUND ================= */
let actx = null, lastPumpSfx = 0;
function audio(){
  if (!settings.sound) return null;
  if (!actx){ try { actx = new (window.AudioContext || window.webkitAudioContext)() } catch(e){ return null } }
  if (actx.state === 'suspended') actx.resume().catch(()=>{});
  return actx;
}
function tone(freq, dur, type, vol, when, slide){
  const a = audio(); if (!a) return;
  const t0 = a.currentTime + (when||0), o = a.createOscillator(), g = a.createGain();
  o.type = type || 'square'; o.frequency.setValueAtTime(freq, t0);
  if (slide) o.frequency.exponentialRampToValueAtTime(slide, t0 + dur);
  g.gain.setValueAtTime(Math.max(.0001, (vol||.1)*settings.volume), t0);
  g.gain.exponentialRampToValueAtTime(.0001, t0 + dur);
  o.connect(g).connect(a.destination); o.start(t0); o.stop(t0 + dur + .03);
}
const SFX = {
  click:()=>tone(620,.05,'square',.06),
  pump:()=>{ const n = performance.now(); if (n - lastPumpSfx > 110){ lastPumpSfx = n; tone(150,.09,'sawtooth',.06,0,90) } },
  cash:()=>{ tone(1320,.07,'square',.09); tone(1760,.28,'square',.09,.07) },
  bad:()=>tone(170,.28,'square',.1,0,85),
  car:()=>{ tone(392,.12,'triangle',.14); tone(330,.18,'triangle',.14,.13) },
  buy:()=>{ tone(880,.06,'square',.07); tone(1175,.1,'square',.07,.06) },
  day:()=>{ [523,659,784,1046].forEach((f,i)=>tone(f,.25,'triangle',.11,i*.11)) },
  pick:()=>tone(980,.05,'triangle',.1),
  paper:()=>{
    const a = audio(); if (!a) return;
    const len = Math.floor(a.sampleRate*.3), buf = a.createBuffer(1, len, a.sampleRate), d = buf.getChannelData(0);
    for (let i=0;i<len;i++) d[i] = (Math.random()*2-1)*(1-i/len)*(Math.random()<.5?1:.3);
    const src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
    src.buffer = buf; f.type = 'highpass'; f.frequency.value = 1600; g.gain.value = .18*settings.volume;
    src.connect(f).connect(g).connect(a.destination); src.start();
  },
};

/* ================= DATA ================= */
const DAY = 180;
const FUELS = [
  {id:'e10', cost:1.30, market:1.759, color:'#2FA84F', w:.5},
  {id:'dsl', cost:1.25, market:1.659, color:'#F2B705', w:.35},
  {id:'plus', cost:1.45, market:1.899, color:'#E23B36', w:.15},
];
const PRODUCTS = [
  {id:'coffee', icon:'☕', cost:.40, price:2.49, box:20, w:3},
  {id:'cola', icon:'🥤', cost:.55, price:2.29, box:12, w:2},
  {id:'pretzel', icon:'🥨', cost:.35, price:1.79, box:12, w:2},
  {id:'choco', icon:'🍫', cost:.50, price:1.49, box:12, w:2},
  {id:'sandwich', icon:'🥪', cost:1.10, price:3.99, box:10, w:2},
  {id:'juice', icon:'🧃', cost:.70, price:2.19, box:12, w:1.5},
  {id:'wiper', icon:'🧴', cost:1.80, price:5.49, box:6, w:.7},
  {id:'oil', icon:'🛢️', cost:4.50, price:12.99, box:6, w:.5},
];
const UPG = [
  {id:'pump', costs:[600,1500], eff:l=>t('e_pump',{n:2+l+STATIONS[s.upg.station].pumps})},
  {id:'nozzle', costs:[150,400,900], eff:l=>t('e_nozzle',{n:tapL(l)})},
  {id:'hold', costs:[350], eff:l=>l?t('e_hold',{n:holdRate()}):t('e_holdOff')},
  {id:'tank', costs:[300,700,1500], eff:l=>t('e_tank',{l:fmtL(tankMax(l))})},
  {id:'ads', costs:[250,600,1200], eff:l=>t('e_ads',{n:l*25})},
];
const DEALS = [
  {id:'rheintal', who:'Rheintal Mineralöl', kind:'disc', targets:['dsl'], pct:.12, days:3, fee:120},
  {id:'nordtank', who:'Nordtank GmbH', kind:'disc', targets:['e10'], pct:.10, days:3, fee:150},
  {id:'alpen', who:'Alpen Raffinerie', kind:'disc', targets:['plus'], pct:.15, days:2, fee:90},
  {id:'knusper', who:'Knusper Großhandel', kind:'disc', targets:['pretzel','choco'], pct:.25, days:4, fee:50},
  {id:'vogt', who:'Getränke Vogt', kind:'disc', targets:['cola','juice'], pct:.25, days:4, fee:50},
  {id:'krume', who:'Bäckerei Krume', kind:'unlock', product:'sandwich', fee:180},
  {id:'lenz', who:'Obsthof Lenz', kind:'unlock', product:'juice', fee:120},
  {id:'pflege', who:'AutoPflege Nord', kind:'unlock', product:'wiper', fee:150},
  {id:'motorwerk', who:'Motorwerk Öle', kind:'unlock', product:'oil', fee:300},
  {id:'radio', who:'Radio Autobahn 98', kind:'traffic', pct:.4, days:2, fee:200},
];
const CAR_COLORS = ['#36AEE0','#E23B36','#F2B705','#7B61FF','#2FA84F','#F28C28','#E9EDF2','#4A5568'];
const SKIN = ['#F2C9A0','#D9A27A','#A86F4C','#7A4B2E','#F5D7B8'];
const TAX_EVERY = 7, TAX_RATE = .15;
const STATIONS = [
  {id:'country', rent:90, traffic:1, pumps:0, mkt:1},
  {id:'city', rent:170, traffic:1.45, pumps:1, mkt:1.03},
  {id:'highway', rent:300, traffic:2, pumps:2, mkt:1.07},
];
const BIG = [{id:'shop', costs:[1200]}, {id:'wc', costs:[2500,6000]}, {id:'wash', costs:[4000,9000]}, {id:'station', costs:[15000,45000]}];
const WC = [null, {fee:1, ch:.2}, {fee:1, ch:.25, shower:5}];
const WASH = [null, {price:9.99, dur:14}, {price:14.99, dur:9}];
const LOAN_DAYS = 28, LOAN_RATE = .08, DAY_FEE = .05, LOAN_SIZES = [5000, 10000];
// weekly news: cost = wholesale change, mkt = area pump price change, traffic = drivers on the road
const NEWS = [
  {id:'opec', g:'crude', cost:{all:.08}, mkt:{all:.07}},
  {id:'glut', g:'crude', cost:{all:-.07}, mkt:{all:-.06}},
  {id:'refinery', g:'dsl', cost:{dsl:.12}, mkt:{dsl:.10}},
  {id:'harvest', g:'dsl', cost:{}, mkt:{dsl:.05}},
  {id:'bio', g:'e10', cost:{e10:-.08}, mkt:{e10:-.06}},
  {id:'discounter', g:'local', cost:{}, mkt:{all:-.06}},
  {id:'reno', g:'local', cost:{}, mkt:{all:.05}},
  {id:'holiday', g:'traffic', cost:{}, mkt:{all:.03}, traffic:.3},
  {id:'rain', g:'traffic', cost:{}, mkt:{}, traffic:-.2},
  {id:'strike', g:'supply', cost:{all:.05}, mkt:{all:.06}},
  {id:'rally', g:'plus', cost:{plus:.03}, mkt:{plus:.10}},
  {id:'euro', g:'supply', cost:{all:.04}, mkt:{all:.04}},
  {id:'co2', g:'tax', cost:{all:.05}, mkt:{all:.05}},
];
const NEWS_BY = Object.fromEntries(NEWS.map(n=>[n.id,n]));

const $ = q => document.querySelector(q);
const CURS = {EUR:{r:1, loc:'de-DE', sym:'€'}, USD:{r:1.08, loc:'en-US', sym:'$'}, GBP:{r:.85, loc:'en-GB', sym:'£'}, CHF:{r:.94, loc:'de-CH', sym:'CHF'}, TRY:{r:50, loc:'tr-TR', sym:'₺'}};
const cur = () => CURS[settings.currency] || CURS.EUR;
const curCode = () => CURS[settings.currency] ? settings.currency : 'EUR';
const eur = n => (n*cur().r).toLocaleString(cur().loc,{style:'currency',currency:curCode()});
// fuel prices per liter: 3 decimals like a real pump sign (2 for high-value currencies)
const curL = n => { const d = cur().r >= 10 ? 2 : 3; return (n*cur().r).toLocaleString(cur().loc,{style:'currency',currency:curCode(),minimumFractionDigits:d,maximumFractionDigits:d}) };
const decL = (n,d) => n.toFixed(d).replace('.', (1.5).toLocaleString(cur().loc).charAt(1));
const priceStep = () => (cur().r >= 10 ? .5 : .01)/cur().r;
const dec = (n,d) => n.toFixed(d).replace('.',',');
const fmtL = n => Math.round(n).toLocaleString('de-DE') + ' L';
const rnd = (a,b) => a + Math.random()*(b-a);
const pick = a => a[Math.floor(Math.random()*a.length)];
const tapL = l => 3 + l*2;
const tankMax = l => 3000 + l*2000;
const holdRate = () => tapL(s.upg.nozzle)*3;
const FUEL = Object.fromEntries(FUELS.map(f=>[f.id,f]));
const PROD = Object.fromEntries(PRODUCTS.map(p=>[p.id,p]));
const DEAL = Object.fromEntries(DEALS.map(d=>[d.id,d]));
const fN = id => t('f_'+id), pN = id => t('p_'+id);
function dealText(d){
  if (d.kind === 'disc') return t('d_disc',{t:d.targets.map(x=>FUEL[x]?fN(x):pN(x)).join(' & '), p:Math.round(d.pct*100)});
  if (d.kind === 'unlock') return t('d_unlock',{p:pN(d.product)});
  return t('d_traffic',{p:Math.round(d.pct*100)});
}

/* ================= STATE ================= */
function blankDay(){ return {fuel:0, shop:0, spent:0, cars:0, lost:0, pricePass:0, fullPass:0, shoppers:0, fs:{}, ps:{}, fb:{}, pb:{}, ws:{}, theft:{}, up:0, dl:0, st:0, loanIn:0, wash:0, tips:0, fine:0, police:0, ana:0, mgr:0, ext:0, reward:0, wc:0, wcN:0, fameUp:0, sh:0, shN:0, festival:0, rally:0, rent:0, viral:0, wedding:0, safety:0, repair:0} }
// ledger helper: o[k] collects quantity, money and purchase cost (for margin)
function book(o, k, q, e, c){ const r = o[k] || (o[k] = {q:0, e:0, c:0}); r.q += q; r.e += e; r.c += c||0 }
function fresh(){
  return {v:1, name:'Lacumexple', money:800, day:1, t:0, seen:false,
    price:{e10:1.759, dsl:1.659, plus:1.899}, market:{e10:1.759, dsl:1.659, plus:1.899},
    tank:{e10:2000, dsl:2000, plus:1200},
    stock:{coffee:20, cola:10, pretzel:10, choco:10},
    unlocked:['coffee','cola','pretzel','choco'],
    upg:{pump:0,nozzle:0,hold:0,tank:0,ads:0,station:0,wash:0,shop:0,wc:0}, rating:3.5, reviews:[], fame:.08, reviewCount:0, story:{stage:'neighbors', cars:0}, side:{food:0, rally:0, taxi:0}, sideLast:{}, sideOk:{}, staff:[], sid:0, applicants:null,
    active:[], offers:[], today:blankDay(), history:[], taxBase:0, loan:null, totals:{cars:0, sales:0}};
}
/* ---------- staff ---------- */
const STAFF_MAX = {attendant:3, cashier:2, analyst:1, manager:1, cleaner:1};
const ROLES = ['attendant','cashier','analyst','manager','cleaner'];
const SPEED = {attendant:[.8,1.2,1.7], cashier:[8,6,4], analyst:[90,96,100], manager:[20,30,35], cleaner:[50,75,100]}; // L/s per pump · seconds per customer
const WAGE = {attendant:[55,70,95], cashier:[45,60,80], analyst:[90,120,160], manager:[60,80,110], cleaner:[40,50,65]};
// first names that fit the chosen language; people store an index so their name follows a language switch
const FIRSTS = {
  de:['Lena','Jonas','Sophie','Max','Mia','Paul','Hannah','Lukas','Nina','Felix','Clara','Ben','Anna','Tim','Laura','Jan','Marie','Finn','Julia','Leon','Emma','Moritz','Lea','Tobias'],
  en:['Emily','Jack','Olivia','Harry','Sophie','George','Amelia','Oliver','Grace','Noah','Chloe','James','Lily','Thomas','Ella','Henry','Mia','Charlie','Ruby','Daniel','Isla','Sam','Lucy','Ben'],
  tr:['Elif','Murat','Zeynep','Emre','Ayşe','Can','Selin','Ali','Deniz','Yusuf','Merve','Burak','Ece','Kerem','Defne','Mert','Esra','Onur','Buse','Kaan','İrem','Hakan','Gizem','Serkan'],
ru:["Анна", "Дмитрий", "Мария", "Иван", "Елена", "Алексей", "Ольга", "Сергей", "Наталья", "Андрей", "Татьяна", "Михаил", "Юлия", "Никита", "Ксения", "Артём", "Дарья", "Павел", "Алина", "Егор", "Вера", "Кирилл", "Полина", "Роман"],
es:["Lucía", "Hugo", "Martina", "Mateo", "Sofía", "Leo", "Paula", "Daniel", "Valeria", "Pablo", "Carla", "Álex", "Elena", "Manuel", "Noa", "Diego", "Julia", "Adrián", "Irene", "Marcos", "Sara", "Javier", "Lola", "Iker"],
fr:["Camille", "Lucas", "Léa", "Hugo", "Manon", "Louis", "Chloé", "Gabriel", "Emma", "Jules", "Inès", "Arthur", "Jade", "Nathan", "Louise", "Tom", "Zoé", "Raphaël", "Alice", "Paul", "Lina", "Noah", "Sarah", "Maxime"],
zh:["小雨", "子轩", "欣怡", "浩宇", "梓涵", "俊杰", "诗琪", "宇航", "雨桐", "晨阳", "佳怡", "思远", "嘉欣", "天佑", "若曦", "博文", "语嫣", "一鸣", "雅琪", "志强", "梦瑶", "文博", "婉清", "家豪"],
ja:["ユイ", "ハルト", "サクラ", "ソウタ", "アオイ", "レン", "ヒナ", "ユウト", "ミユ", "カイト", "リコ", "タクミ", "ナナ", "ダイキ", "アヤカ", "コウキ", "メイ", "ショウ", "ユナ", "リク", "カナ", "ケイ", "マオ", "シュン"],
ko:["지은", "민준", "서연", "도윤", "하은", "시우", "지민", "예준", "수빈", "주원", "유나", "건우", "채원", "현우", "다은", "지호", "소율", "은우", "하린", "준서", "예린", "태윤", "나연", "선우"],
pl:["Ola", "Kuba", "Zuzia", "Bartek", "Julia", "Kacper", "Ania", "Tomek", "Magda", "Paweł", "Natalia", "Szymon", "Ewa", "Piotr", "Karolina", "Adam", "Marta", "Wojtek", "Monika", "Krzysiek", "Gosia", "Łukasz", "Basia", "Igor"],
nl:["Sanne", "Daan", "Emma", "Lars", "Julia", "Sem", "Lisa", "Bram", "Anouk", "Thijs", "Fleur", "Ruben", "Eva", "Stijn", "Noa", "Luuk", "Iris", "Milan", "Femke", "Jesse", "Roos", "Niels", "Lotte", "Koen"],
ar:["ليلى", "يوسف", "مريم", "أحمد", "سارة", "خالد", "نور", "عمر", "هبة", "علي", "رنا", "سامي", "دانة", "فادي", "لينا", "ماجد", "ياسمين", "زياد", "هالة", "باسل", "جنى", "رامي", "سلمى", "وليد"],
};
const FIRST = FIRSTS.de;
const firstName = i => { const L = FIRSTS[settings.lang] || FIRSTS.en; return L[i % L.length] };
const CYR = {A:'А',B:'Б',D:'Д',E:'Е',F:'Ф',G:'Г',H:'Х',K:'К',L:'Л',M:'М',N:'Н',P:'П',R:'Р',S:'С',T:'Т',W:'В',Y:'Я',Z:'З'};
const NOINIT = {zh:1,ja:1,ko:1,ar:1};
const pname = p => p.ni != null ? (NOINIT[settings.lang] ? firstName(p.ni) : firstName(p.ni) + ' ' + (settings.lang === 'ru' ? (CYR[p.si] || p.si) : p.si) + '.') : p.name;
const rname = r => r.ni != null ? firstName(r.ni) : r.n;
// casual, slangy and funny reviews, mixed in with the normal ones
const REVFUN = {
 de:{rv_fast:['schnell wie nix 👍 top','war in 2 min wieder auf der autobahn, geil','der typ an der säule hat getankt als gäbs kein morgen 😂'],
  rv_ok:['passt scho','joa. tankstelle halt. 4 sterne weil der kaffee warm war'],
  rv_slowok:['hat gedauert aber egal, hab nen ganzen podcast fertig gehört','ging so. mein hamster tankt schneller'],
  rv_gone:['10 min gewartet, nix passiert. tschüss','bin wieder gefahren, im tank ist jetzt nur luft lol'],
  rv_empty:['KEIN SPRIT an ner TANKSTELLE?? 🙃','säule leer, herz leer'],
  rv_cheap:['billig wie nix, geil!!!','preise so niedrig, ich hab zweimal getankt 😅'],
  rv_pricey:['preise wie aufm mond 🌙','für den preis will ich, dass der sprit nach erdbeere riecht'],
  rv_shopok:['brezel war geil','kaffee 10/10, würde wieder herfahren'],
  rv_soldout:['wollte schoki, gab nix. trauer','regale leerer als mein kühlschrank'],
  rv_waitshop:['schlange an der kasse länger als mein urlaub','bin beim warten 3 jahre älter geworden'],
  rv_wash:['auto glänzt so, dass die nachbarn ne sonnenbrille brauchen 😎','waschanlage geil, sogar die mücken sind weg'],
  rv_washwait:['waschanlage? eher warteanlage','bis ich dran war hats geregnet, auto war eh sauber'],
  rv_wc:['endlich ein klo 🙏 rettung in letzter sekunde','klo sauberer als meine wohnung'],
  rv_wcdirty:['klo war ein tatort 🤢','hab lieber im wald angehalten']},
 en:{rv_fast:['fast af 👍','in and out in 2 mins, legend','pump guy went full formula 1 😂'],
  rv_ok:['its fine i guess','yeah. a gas station. coffee was hot so 4 stars'],
  rv_slowok:['took ages but i finished my podcast so whatever','meh. my grandma pumps faster'],
  rv_gone:['waited 10 mins, nothing. bye','left with a tank full of air lol'],
  rv_empty:['NO FUEL at a GAS STATION?? 🙃','pump empty, heart empty'],
  rv_cheap:['dirt cheap, love it!!!','prices so low i filled up twice 😅'],
  rv_pricey:['prices from outer space 🚀','for that price the fuel better smell like strawberries'],
  rv_shopok:['pretzel was fire 🔥','coffee 10/10 would drive 50 miles again'],
  rv_soldout:['wanted chocolate. there was none. sad','shelves emptier than my fridge'],
  rv_waitshop:['queue longer than my holiday','aged 3 years waiting at the till'],
  rv_wash:['car so shiny the neighbours need sunglasses 😎','even the bugs are gone, nice'],
  rv_washwait:['car wash? more like car wait','by the time it was my turn it rained and the car was clean anyway'],
  rv_wc:['finally a toilet 🙏 saved my life','toilet cleaner than my flat'],
  rv_wcdirty:['toilet was a crime scene 🤢','would rather use the woods']},
 tr:{rv_fast:['çok hızlı abi 👍','2 dakikada çıktım, efsane','pompacı formula 1 gibi doldurdu 😂'],
  rv_ok:['idare eder','eh işte. benzinlik. kahve sıcaktı, 4 yıldız'],
  rv_slowok:['uzun sürdü ama podcastimi bitirdim, neyse','eh. babaannem daha hızlı doldurur'],
  rv_gone:['10 dk bekledim kimse yok. bay bay','depoda sadece hava var şu an lol'],
  rv_empty:['BENZİNLİKTE BENZİN YOK?? 🙃','pompa boş, kalbim boş'],
  rv_cheap:['bedava gibi, süper!!!','fiyatlar o kadar ucuz ki iki kere doldurdum 😅'],
  rv_pricey:['fiyatlar uzaydan gelmiş 🚀','bu fiyata benzin çilek kokmalı'],
  rv_shopok:['simit efsaneydi 🔥','kahve 10/10, yine gelirim'],
  rv_soldout:['çikolata istedim, yokmuş. hüzün','raflar benim buzdolabımdan daha boş'],
  rv_waitshop:['kasadaki sıra tatilimden uzundu','beklerken 3 yaş yaşlandım'],
  rv_wash:['araba öyle parlıyor ki komşular güneş gözlüğü taktı 😎','sinekler bile gitmiş, süper'],
  rv_washwait:['oto yıkama mı oto bekleme mi','sıra gelene kadar yağmur yağdı, araba zaten temizlendi'],
  rv_wc:['sonunda tuvalet 🙏 hayatımı kurtardınız','tuvalet benim evden temiz'],
  rv_wcdirty:['tuvalet olay yeri gibiydi 🤢','ormanda dursam daha iyiydi']},
ru:{"rv_fast": ["быстро капец 👍", "2 минуты и я уже еду, легенда", "заправщик как в формуле 1 😂"], "rv_ok": ["норм в целом", "ну заправка как заправка. кофе горячий, 4 звезды"], "rv_slowok": ["долго, зато дослушал подкаст", "ну такое. моя бабушка быстрее заправляет"], "rv_gone": ["ждал 10 минут, ноль. пока", "уехал с баком воздуха лол"], "rv_empty": ["НЕТ БЕНЗИНА на ЗАПРАВКЕ?? 🙃", "колонка пустая, душа пустая"], "rv_cheap": ["дёшево и сердито, кайф!!!", "так дёшево что заправился дважды 😅"], "rv_pricey": ["цены как с луны 🌙", "за такие деньги бензин должен пахнуть клубникой"], "rv_shopok": ["крендель огонь 🔥", "кофе 10/10, приеду ещё"], "rv_soldout": ["хотел шоколадку, а её нет. грусть", "полки пустее моего холодильника"], "rv_waitshop": ["очередь длиннее моего отпуска", "постарел на 3 года пока стоял у кассы"], "rv_wash": ["машина блестит так, что соседям нужны очки 😎", "даже мошки отмылись, класс"], "rv_washwait": ["автомойка? скорее автоожидалка", "пока дошла очередь, пошёл дождь и всё отмыл"], "rv_wc": ["наконец-то туалет 🙏 спасли жизнь", "туалет чище моей квартиры"], "rv_wcdirty": ["туалет как место преступления 🤢", "лучше бы в лесу остановился"]},
es:{"rv_fast": ["rapidísimo tío 👍", "en 2 minutos fuera, una leyenda", "el gasolinero iba en modo fórmula 1 😂"], "rv_ok": ["pues bien supongo", "sí. una gasolinera. café caliente así que 4 estrellas"], "rv_slowok": ["tardaron siglos pero terminé mi podcast así que bueno", "meh. mi abuela llena más rápido"], "rv_gone": ["10 min esperando y nada. adiós", "me fui con el depósito lleno de aire jaja"], "rv_empty": ["¿¿SIN GASOLINA en una GASOLINERA?? 🙃", "surtidor vacío, corazón vacío"], "rv_cheap": ["baratísimo, me encanta!!!", "tan barato que llené dos veces 😅"], "rv_pricey": ["precios de otro planeta 🚀", "a ese precio la gasolina debería oler a fresa"], "rv_shopok": ["el pretzel era top 🔥", "café 10/10 volvería a conducir 50 km"], "rv_soldout": ["quería chocolate. no había. qué triste", "estanterías más vacías que mi nevera"], "rv_waitshop": ["cola más larga que mis vacaciones", "envejecí 3 años esperando en la caja"], "rv_wash": ["coche tan brillante que los vecinos necesitan gafas de sol 😎", "hasta los mosquitos se fueron, guay"], "rv_washwait": ["¿lavadero? más bien esperadero", "cuando me tocó llovió y el coche ya estaba limpio"], "rv_wc": ["por fin un baño 🙏 me salvasteis la vida", "baño más limpio que mi piso"], "rv_wcdirty": ["el baño era la escena de un crimen 🤢", "mejor me hubiera ido al monte"]},
fr:{"rv_fast": ["trop rapide 👍", "2 min et c’était plié, une légende", "le pompiste en mode formule 1 😂"], "rv_ok": ["ça va j’imagine", "bon. une station quoi. café chaud donc 4 étoiles"], "rv_slowok": ["super long mais j’ai fini mon podcast donc bon", "bof. ma grand-mère fait le plein plus vite"], "rv_gone": ["10 min d’attente, rien. bye", "reparti avec un réservoir plein d’air mdr"], "rv_empty": ["PLUS D’ESSENCE dans une STATION ?? 🙃", "pompe vide, cœur vide"], "rv_cheap": ["pas cher du tout, j’adore !!!", "tellement pas cher que j’ai fait le plein deux fois 😅"], "rv_pricey": ["des prix venus de l’espace 🚀", "à ce prix l’essence devrait sentir la fraise"], "rv_shopok": ["le bretzel était de feu 🔥", "café 10/10 je referais 50 km pour lui"], "rv_soldout": ["je voulais du chocolat. y en avait pas. triste", "rayons plus vides que mon frigo"], "rv_waitshop": ["file plus longue que mes vacances", "j’ai pris 3 ans à attendre à la caisse"], "rv_wash": ["voiture tellement brillante que les voisins mettent des lunettes de soleil 😎", "même les moustiques sont partis, top"], "rv_washwait": ["station de lavage ? plutôt station d’attente", "le temps que ce soit mon tour il a plu et la voiture était propre"], "rv_wc": ["enfin des toilettes 🙏 vous m’avez sauvé la vie", "toilettes plus propres que mon appart"], "rv_wcdirty": ["toilettes = scène de crime 🤢", "j’aurais mieux fait d’aller dans les bois"]},
zh:{"rv_fast": ["快到飞起 👍", "2 分钟搞定，传奇", "加油小哥开启 F1 模式 😂"], "rv_ok": ["还行吧", "嗯。加油站嘛。咖啡是热的，4 星"], "rv_slowok": ["好慢，不过我听完了一期播客", "一般般。我奶奶加油都比这快"], "rv_gone": ["等了 10 分钟，啥也没有。拜", "油箱里只有空气地走了哈哈"], "rv_empty": ["加油站居然没油？？🙃", "油枪空了，心也空了"], "rv_cheap": ["便宜到哭，爱了！！！", "便宜到我加了两次 😅"], "rv_pricey": ["价格来自外太空 🚀", "这个价，油最好是草莓味的"], "rv_shopok": ["卷饼绝了 🔥", "咖啡 10/10，愿意再开 50 公里来喝"], "rv_soldout": ["想买巧克力，没有。伤心", "货架比我家冰箱还空"], "rv_waitshop": ["排的队比我的假期还长", "在收银台等得老了三岁"], "rv_wash": ["车亮到邻居都得戴墨镜 😎", "连虫子都洗掉了，赞"], "rv_washwait": ["洗车？还是等车吧", "轮到我时下雨了，车自己就干净了"], "rv_wc": ["终于有厕所了 🙏 救了我一命", "厕所比我家还干净"], "rv_wcdirty": ["厕所像案发现场 🤢", "还不如去小树林"]},
ja:{"rv_fast": ["爆速 👍", "2分で終わった、神", "給油係がF1モード 😂"], "rv_ok": ["まあまあ", "うん。スタンドだね。コーヒーは熱かった、星4"], "rv_slowok": ["遅いけど、ポッドキャスト1本聴けた", "微妙。うちのばあちゃんのほうが速い"], "rv_gone": ["10分待って何もなし。バイバイ", "タンクに空気だけ入れて帰ったわw"], "rv_empty": ["燃料のないスタンド？？🙃", "ノズルも空、心も空"], "rv_cheap": ["安すぎて泣いた、最高！！！", "安いから2回入れちゃった 😅"], "rv_pricey": ["宇宙価格 🚀", "この値段ならいちご味の燃料にしてほしい"], "rv_shopok": ["プレッツェル神 🔥", "コーヒー10/10、50キロ遠回りしてでも来る"], "rv_soldout": ["チョコ欲しかったのにない。悲しい", "うちの冷蔵庫より棚が空っぽ"], "rv_waitshop": ["休暇より長い行列", "レジで3歳老けた"], "rv_wash": ["車がまぶしすぎてご近所さんがサングラス 😎", "虫まで取れた、神"], "rv_washwait": ["洗車？いや待車", "順番が来たら雨で車がきれいになった"], "rv_wc": ["やっとトイレ 🙏 命拾い", "うちよりトイレがきれい"], "rv_wcdirty": ["トイレが事件現場 🤢", "森のほうがまし"]},
ko:{"rv_fast": ["완전 빠름 👍", "2분 컷, 레전드", "주유원 F1 모드 😂"], "rv_ok": ["그럭저럭", "음. 주유소네. 커피는 뜨거웠음, 별 4개"], "rv_slowok": ["느리지만 팟캐스트 한 편 다 들음", "그냥저냥. 우리 할머니가 더 빠름"], "rv_gone": ["10분 기다렸는데 아무도 없음. 안녕", "탱크에 공기만 넣고 감 ㅋㅋ"], "rv_empty": ["기름 없는 주유소?? 🙃", "노즐도 비고 마음도 비고"], "rv_cheap": ["싸서 울었다, 최고!!!", "너무 싸서 두 번 넣음 😅"], "rv_pricey": ["우주 가격 🚀", "이 가격이면 기름이 딸기 맛이어야 함"], "rv_shopok": ["프레첼 미쳤다 🔥", "커피 10/10, 50킬로 돌아서라도 옴"], "rv_soldout": ["초콜릿 사려 했는데 없음. 슬픔", "진열대가 우리 집 냉장고보다 비었음"], "rv_waitshop": ["줄이 내 휴가보다 김", "계산대에서 3년 늙음"], "rv_wash": ["차가 너무 반짝여서 이웃이 선글라스 씀 😎", "벌레까지 싹 지워짐, 굿"], "rv_washwait": ["세차? 아니 대기", "내 차례 오니까 비 와서 저절로 깨끗해짐"], "rv_wc": ["드디어 화장실 🙏 살았다", "우리 집보다 화장실이 깨끗함"], "rv_wcdirty": ["화장실이 범죄 현장 🤢", "차라리 숲이 낫겠다"]},
pl:{"rv_fast": ["Ekspresowo 👍", "2 minuty i po sprawie, legenda", "Pan od dystrybutora w trybie F1 😂"], "rv_ok": ["Może być", "No. Stacja jak stacja. Kawa gorąca, 4 gwiazdki"], "rv_slowok": ["Wolno, ale przesłuchałem cały podcast", "Takie se. Moja babcia tankuje szybciej"], "rv_gone": ["10 minut czekania i nic. Nara", "Odjechałem z powietrzem w baku xD"], "rv_empty": ["Stacja bez paliwa?? 🙃", "Pusty pistolet, puste serce"], "rv_cheap": ["Tanio jak barszcz, kocham!!!", "Tak tanio, że zatankowałem dwa razy 😅"], "rv_pricey": ["Ceny z kosmosu 🚀", "Za tę cenę paliwo powinno być truskawkowe"], "rv_shopok": ["Precel sztos 🔥", "Kawa 10/10, nadłożę 50 km"], "rv_soldout": ["Chciałem czekoladę, nie było. Smutek", "Półki puściej niż w mojej lodówce"], "rv_waitshop": ["Kolejka dłuższa niż mój urlop", "Postarzałem się przy kasie o 3 lata"], "rv_wash": ["Auto tak lśni, że sąsiad nosi okulary 😎", "Nawet muchy zeszły, git"], "rv_washwait": ["Myjnia? Raczej czekalnia", "Zanim przyszła kolej, deszcz umył auto"], "rv_wc": ["W końcu toaleta 🙏 uratowało mi życie", "Czyściej niż u mnie w domu"], "rv_wcdirty": ["Toaleta jak miejsce zbrodni 🤢", "Już lepiej las"]},
nl:{"rv_fast": ["Supersnel 👍", "2 minuten klaar, legend", "Pompbediende in F1-modus 😂"], "rv_ok": ["Prima hoor", "Ja. Tankstation. Koffie was heet, 4 sterren"], "rv_slowok": ["Traag, maar ik heb een hele podcast geluisterd", "Mwah. Mijn oma tankt sneller"], "rv_gone": ["10 min gewacht, niks. Doei", "Met lucht in de tank weggereden haha"], "rv_empty": ["Tankstation zonder brandstof?? 🙃", "Leeg pistool, leeg hart"], "rv_cheap": ["Spotgoedkoop, love it!!!", "Zo goedkoop dat ik twee keer getankt heb 😅"], "rv_pricey": ["Prijzen uit de ruimte 🚀", "Voor die prijs moet de benzine naar aardbei smaken"], "rv_shopok": ["Pretzel is echt goud 🔥", "Koffie 10/10, rij er 50 km voor om"], "rv_soldout": ["Wilde chocola, was er niet. Verdrietig", "Schappen leger dan mijn koelkast"], "rv_waitshop": ["Rij langer dan mijn vakantie", "3 jaar ouder geworden bij de kassa"], "rv_wash": ["Auto glimt zo erg dat de buren een zonnebril dragen 😎", "Zelfs de muggen zijn eraf, nice"], "rv_washwait": ["Wasstraat? Eerder wachtstraat", "Tegen de tijd dat ik aan de beurt was, had de regen hem al gewassen"], "rv_wc": ["Eindelijk een wc 🙏 levensredder", "Schoner dan bij mij thuis"], "rv_wcdirty": ["Wc was een plaats delict 🤢", "Dan liever de bosjes"]},
ar:{"rv_fast": ["سريع جدًا 👍", "خلصت بدقيقتين، أسطورة", "عامل المضخة بوضع الفورمولا 1 😂"], "rv_ok": ["مقبول", "يعني. محطة وقود. القهوة كانت ساخنة، 4 نجوم"], "rv_slowok": ["بطيء، بس سمعت بودكاست كامل", "عادي. جدتي تعبّئ أسرع"], "rv_gone": ["انتظرت 10 دقائق ولا شيء. باي", "مشيت والخزان فيه هوا بس هههه"], "rv_empty": ["محطة بدون وقود؟؟ 🙃", "المسدس فاضي والقلب فاضي"], "rv_cheap": ["رخيص لدرجة البكاء، أحبه!!!", "رخيص لدرجة إني عبّيت مرتين 😅"], "rv_pricey": ["أسعار من الفضاء 🚀", "بهالسعر لازم البنزين يكون بطعم الفراولة"], "rv_shopok": ["المعجنات خرافية 🔥", "القهوة 10/10، أمشي 50 كم عشانها"], "rv_soldout": ["بدي شوكولاتة، ما في. حزين", "الرفوف أفضى من ثلاجتي"], "rv_waitshop": ["الطابور أطول من إجازتي", "كبرت 3 سنين عند الصندوق"], "rv_wash": ["السيارة تلمع لدرجة الجيران لبسوا نظارات 😎", "حتى الحشرات راحت، تمام"], "rv_washwait": ["مغسلة؟ قصدك صالة انتظار", "لما جا دوري المطر غسلها"], "rv_wc": ["أخيرًا حمّام 🙏 أنقذ حياتي", "أنظف من بيتي"], "rv_wcdirty": ["الحمّام مسرح جريمة 🤢", "الغابة أرحم"]},
};
function revText(r){
  if (r.k === 'rv_gang') return st('rv_gang');
  const fun = r.f && (REVFUN[settings.lang] || REVFUN.en)[r.k];
  return fun ? fun[Math.floor(r.u*fun.length)] : t(r.k);
}
const AVA = ['#36AEE0','#E23B36','#7B61FF','#2FA84F','#F28C28','#4A5568','#1F86B8'];
function mkPerson(role, tier){
  if (!tier){ const r = Math.random(); tier = r < .5 ? 1 : r < .85 ? 2 : 3 }
  const ni = Math.floor(Math.random()*24), si = pick('ABDEFGHKLMNPRSTWYZ'.split(''));
  return {id:++s.sid, ni, si, name:firstName(ni)+' '+si+'.', role, tier,
    wage:WAGE[role][tier-1] + Math.round(rnd(0,10)), color:pick(AVA), since:s.day};
}
function rollApplicants(){
  const pool = [['attendant',.36], ['cashier', s.upg.shop ? .26 : 0], ['analyst',.14], ['manager',.14], ['cleaner', s.upg.wc ? .2 : 0]].filter(x=>x[1]);
  s.applicants = [0,1,2].map(()=>{ let r = Math.random()*pool.reduce((a,x)=>a+x[1],0); for (const [k,w] of pool){ if ((r -= w) <= 0) return mkPerson(k) } return mkPerson('attendant') });
}
const staffOf = r => s.staff.filter(x=>x.role===r);
const attRate = () => staffOf('attendant').reduce((a,x)=>a+SPEED.attendant[x.tier-1],0);
const cashRate = () => staffOf('cashier').reduce((a,x)=>a+1/SPEED.cashier[x.tier-1],0);
const hireFee = p => p.wage*3;
let s = null, hasSave = false;
try { s = JSON.parse(localStorage.getItem('lacumexple-v1') || localStorage.getItem('fillup-v1')) } catch(e){ s = null }
if (s && s.v === 1 && s.seen){ hasSave = true }
if (!s || s.v !== 1){ s = fresh(); rollOffers() }
if (s.upg && s.upg.shop == null) s.upg.shop = 1; // older saves already had their shop open
s.upg = Object.assign({pump:0,nozzle:0,hold:0,tank:0,ads:0,station:0,wash:0,shop:0,wc:0}, s.upg);
if (s.rating == null) s.rating = 3.5;
if (s.wcClean == null) s.wcClean = 1;
if (s.fame == null) s.fame = Math.min(.9, .15 + .06*s.day); // older saves keep most of their traffic
s.reviewCount = s.reviewCount || 0;
// older saves: give people a name index so their names match the language
(s.reviews||[]).forEach(r=>{ if (r.ni == null && r.n !== 'Vito') r.ni = Math.floor(Math.random()*24) });
if (!s.story) s.story = {stage: s.day <= 3 ? 'neighbors' : 'police1', cars:0};
if (!s.side){ s.side = {food:0, rally:0, taxi:0}; s.sideLast = {}; s.sideOk = {} }
s.reviews = s.reviews || [];
s.sid = s.sid || 0;
if (!s.staff){ // older saves: staff used to be upgrade levels
  s.staff = [];
  for (let i=0;i<(s.upg.attendant||0);i++) s.staff.push(mkPerson('attendant', 2));
  for (let i=0;i<(s.upg.cashier||0);i++) s.staff.push(mkPerson('cashier', 2));
}
delete s.upg.attendant; delete s.upg.cashier;
(s.staff||[]).concat(s.applicants||[]).forEach(p=>{ if (p.ni == null){ p.ni = Math.floor(Math.random()*24); p.si = (p.name||'X. X.').split(' ')[1]?.charAt(0) || 'K' } });
if (!s.applicants) rollApplicants();
s.taxBase = s.taxBase || 0;
s.name = s.name || 'Lacumexple';
s.totals = s.totals || {cars:0, sales:0};
['fs','ps','fb','pb','ws','theft'].forEach(k=>{ if (!s.today[k]) s.today[k] = {} });
['up','dl','loanIn','st','wash','tips','fine','police','ana','mgr','ext','reward','wc','wcN','fameUp','sh','shN','festival','rally','rent','viral','wedding','safety','repair'].forEach(k=>{ s.today[k] = s.today[k] || 0 });
if (s.loan === undefined) s.loan = null;
if (s.money < 0 && !s.loan) s.bankPending = true; // older saves that already slipped into the red
function newWeek(){
  const pool = NEWS.slice(), picked = [], groups = new Set();
  while (picked.length < 3 && pool.length){
    const n = pool.splice(Math.floor(Math.random()*pool.length),1)[0];
    if (groups.has(n.g)) continue; groups.add(n.g); picked.push(n.id);
  }
  const cost = {}, mkt = {}; let traffic = 1;
  FUELS.forEach(f=>{ cost[f.id] = 1; mkt[f.id] = 1 });
  picked.forEach(id=>{ const n = NEWS_BY[id];
    FUELS.forEach(f=>{ cost[f.id] += (n.cost[f.id]||0) + (n.cost.all||0); mkt[f.id] += (n.mkt[f.id]||0) + (n.mkt.all||0) });
    traffic += n.traffic||0;
  });
  s.week = {n:Math.ceil(s.day/7), news:picked, cost, mkt, traffic};
  if (s.story && s.story.peace && !s.story.printed){ s.week.special = 'gang'; s.story.printed = true }
  rollMarket(); s.paperPending = true;
}
function rollMarket(){ FUELS.forEach(f=>{ s.market[f.id] = Math.floor(f.market*s.week.mkt[f.id]*(STATIONS[s.upg.station]||STATIONS[0]).mkt*(1+rnd(-.02,.02))*100)/100 + .009 }) }
if (!s.week) newWeek();
const esc = x => String(x).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const NAME_MAX = 20;
function save(){ if (!s.seen || s.over) return; try { localStorage.setItem('lacumexple-v1', JSON.stringify(s)); hasSave = true } catch(e){} }

let washQ = [], washCur = null, bigArm = null, anaAcc = 15, mgrAcc = 0;
let pumps = [], queue = [], uid = 0, hold = null, cashAcc = 0, officeTab = 'stock', screenIdx = 0;
let paused = true, menuView = 'main';
const keys = {};

/* ================= ECONOMY ================= */
const pumpCount = () => 2 + s.upg.pump + STATIONS[s.upg.station].pumps;
function disc(id){ return s.active.reduce((m,a)=>{ const d = DEAL[a.id]; return d.kind==='disc' && d.targets.includes(id) ? Math.max(m,d.pct) : m }, 0) }
const fuelCost = id => FUEL[id].cost*(s.week ? s.week.cost[id] : 1)*(1-disc(id));
const prodCost = id => PROD[id].cost*(1-disc(id));
// traffic grows week by week: 45 % in week 1, +10 % every week, full traffic from week 7
const trafficStep = () => Math.min(1, .45 + .1*(Math.ceil(s.day/7) - 1));
function trafficMult(){ let m = 1 + s.upg.ads*.25; s.active.forEach(a=>{ if (DEAL[a.id].kind==='traffic') m += DEAL[a.id].pct }); return m*(s.week ? s.week.traffic : 1)*STATIONS[s.upg.station].traffic*(.2 + .95*s.fame)*trafficStep()*(.75 + .1*s.rating)*(s.today.festival ? 1.8 : 1)*(s.today.viral ? 1.4 : 1) }
function willing(id){ const r = s.price[id]/s.market[id]; return Math.min(1, Math.max(.03, 1-(r-.9)*2.5)) }
function verdict(id){
  const r = s.price[id]/s.market[id];
  if (r < .95) return [t('vCheap'),'#CDEFD6'];
  if (r <= 1.03) return [t('vFair'),'#FFF1C2'];
  if (r <= 1.12) return [t('vPricey'),'#FFD9B0'];
  return [t('vToo'),'#FFC4C1'];
}
function spend(n){ if (s.money < n - 1e-9){ toast(t('notEnough'), true); SFX.bad(); return false } s.money -= n; s.today.spent += n; SFX.buy(); return true }
function bills(){
  const b = [['b_rent',STATIONS[s.upg.station].rent],['b_power',20 + 12*pumpCount() + 4*(s.upg.shop ? s.unlocked.length : 0) + 15*s.upg.wash],['b_water',12 + 20*s.upg.wash + 10*s.upg.wc],['b_ins',18]];
  [['attendant','b_att'],['cashier','b_cash'],['analyst','b_ana'],['manager','b_mgr'],['cleaner','b_cl']].forEach(([r,k])=>{
    const w = staffOf(r).reduce((a,x)=>a+x.wage,0); if (w) b.push([k,w]);
  });
  if (s.upg.ads) b.push(['b_board',15*s.upg.ads]);
  return b;
}
const billTotal = () => bills().reduce((a,x)=>a+x[1],0);

/* ================= PUMPS ================= */
/* ---------- rating ---------- */
function review(score, key){
  s.rating = Math.min(5, Math.max(1, s.rating*.94 + score*.06));
  // word of mouth: good reviews make the station better known, bad ones scare drivers off
  // word of mouth spreads slowly: at most +5 % popularity per day, so the start stays calm
  let dF = (score - 3)*.0025;
  if (dF > 0){ dF = Math.max(0, Math.min(dF, .05 - (s.today.fameUp||0))); s.today.fameUp = (s.today.fameUp||0) + dF }
  s.fame = Math.min(1, Math.max(.05, s.fame + dF)); s.reviewCount++;
  if (key && Math.random() < .35){ s.reviews.unshift({ni:Math.floor(Math.random()*24), sc:score, k:key, d:s.day, f:Math.random() < .5, u:Math.random()}); s.reviews = s.reviews.slice(0,5) }
}
function fuelReview(c){
  const r = c.pat/c.max, pr = s.price[c.fuel]/s.market[c.fuel];
  let sc = r > .6 ? 5 : r > .35 ? 4 : 3, key = sc===5 ? 'rv_fast' : sc===4 ? 'rv_ok' : 'rv_slowok';
  if (pr > 1.12){ sc -= 1; key = 'rv_pricey' } else if (pr < .95 && sc >= 4){ sc = 5; key = 'rv_cheap' }
  review(sc, key);
}
const starStr = v => { const n = Math.round(v); return '★★★★★'.slice(0,n) + '☆☆☆☆☆'.slice(0,5-n) };

function carPasses(){
  const tier = s.upg.station, r0 = Math.random();
  let type = 'car';
  if (r0 < .06 + .04*tier) type = 'truck';
  else if (r0 < .11 + .04*tier) type = 'old';
  // story characters only show up at the pumps after the story has introduced them
  else if (r0 < .15 + .04*tier) type = !storyReached('gang1') ? 'car' : s.story.peace && Math.random() < .6 ? 'car' : 'thief'; // fewer crooks once the gang is caught
  else if (r0 < .18 + .04*tier && !s.today.police && storyReached('police1')) type = 'police';
  // vehicles from the side stories, only once their story has introduced them
  if (type === 'car' && s.sideOk){
    if (s.sideOk.wedding && Math.random() < (s.today.wedding ? .4 : s.sideOk.wedding > 1 ? .02 : 0)) type = 'wedding';
    else if (s.sideOk.taxi && Math.random() < (s.sideOk.taxi > 1 ? .14 : .08)) type = 'taxi';
    else if (s.sideOk.rally && Math.random() < (s.today.rally ? .45 : .05)) type = 'rally';
    else if (s.sideOk.food && Math.random() < .03) type = 'foodtruck';
    else if (s.sideOk.vlog && Math.random() < .03) type = 'camper';
    else if (s.sideOk.fire && Math.random() < .025) type = 'firetruck';
  }
  let f = FUELS[0];
  const model = type === 'car' ? pickModel() : null, M = model && MODELS[model];
  if (type === 'truck' || type === 'taxi' || type === 'foodtruck' || type === 'camper' || type === 'firetruck') f = FUEL.dsl; else if (type === 'wedding') f = FUEL.e10; else if (type === 'old' || type === 'rally') f = FUEL.plus; else if (type === 'police') f = FUEL.e10;
  else { let r = Math.random(); for (const x of FUELS){ if ((r -= (M && M.fuel ? M.fuel[x.id] : x.w)) <= 0){ f = x; break } } }
  if (type !== 'police' && type !== 'thief' && Math.random() > willing(f.id)){ s.today.pricePass++; return }
  const i = pumps.findIndex(c=>!c);
  if (i < 0){ s.today.fullPass++; return }
  const pat = type === 'wedding' ? rnd(22,30) : type === 'foodtruck' ? rnd(50,60) : type === 'truck' ? rnd(55,70) : type === 'thief' ? rnd(18,24) : rnd(26,36);
  const need = type === 'camper' ? Math.round(rnd(50,70)) : type === 'firetruck' ? Math.round(rnd(80,120)) : type === 'wedding' ? Math.round(rnd(30,45)) : type === 'foodtruck' ? Math.round(rnd(60,90)) : type === 'rally' ? Math.round(rnd(40,60)) : type === 'taxi' ? Math.round(rnd(30,50)) : type === 'truck' ? Math.round(rnd(150,250)) : type === 'old' ? Math.round(rnd(30,45)) : M ? Math.round(rnd(M.need[0], M.need[1])) : Math.round(rnd(25,60));
  const color = type === 'camper' ? '#7B61FF' : type === 'firetruck' ? '#E23B36' : type === 'wedding' ? '#FFFFFF' : type === 'taxi' ? '#F2C200' : type === 'rally' ? pick(['#1F5FBF','#E23B36','#F28C28']) : type === 'foodtruck' ? '#F28C28'
    : type === 'old' ? pick(['#8B1E2D','#E9D8B4','#2F6B4F']) : type === 'thief' ? '#2B2F36' : type === 'police' ? '#FFFFFF'
    : type === 'truck' ? pick(['#E23B36','#1F86B8','#F2B705']) : pick(CAR_COLORS);
  pumps[i] = {id:++uid, type, model, fuel:f.id, need, filled:0, pat, max:pat, color};
  if (type === 'police'){ s.today.police = 1; toast(t('policeIn',{n:i+1})); tone(880,.2,'square',.08); tone(660,.2,'square',.08,.22) }
  else SFX.car();
}
function steal(i, c){
  const L = c.filled;
  if (L > 0){ book(s.today.theft, c.fuel, L, L*s.price[c.fuel]); toast(t('theft',{l:fmtL(L), f:fN(c.fuel)}), true); SFX.bad() }
  floatAt(1,'lane'+i,t('theftF'),true);
  c.leaving = true; setTimeout(()=>{ if (pumps[i] === c) pumps[i] = null }, 700);
}
function policeCheck(){
  const bad = FUELS.filter(f=>s.price[f.id]/s.market[f.id] > 1.15);
  if (bad.length){
    const fine = 300; s.money -= fine; s.today.spent += fine; s.today.fine += fine; review(2);
    toast(t('policeFine',{f:bad.map(f=>fN(f.id)).join(', '), x:eur(fine)}), true); SFX.bad();
  } else { review(5); toast(t('policeOk')) }
}
function pumpLiters(i, L){
  const c = pumps[i]; if (!c || c.leaving) return;
  if (s.tank[c.fuel] <= 0.01){ toast(t('tankEmpty',{f:fN(c.fuel)}), true); SFX.bad(); carLeaves(i, false, 'rv_empty'); return }
  const amt = Math.min(L, c.need - c.filled, s.tank[c.fuel]);
  c.filled += amt; s.tank[c.fuel] -= amt;
  if (c.filled >= c.need - 1e-6){
    if (c.type === 'thief' && c.pat/c.max < .5){ steal(i, c); return } // too slow: he drives off
    const rev = c.need * s.price[c.fuel] * (c.type === 'taxi' ? .95 : 1); // taxi fleet contract: 5 % off
    s.money += rev; s.today.fuel += rev; s.today.cars++; if (s.story) s.story.cars++;
    book(s.today.fs, c.fuel, c.need, rev, c.need*fuelCost(c.fuel));
    floatAt(1, 'lane'+i, '+'+eur(rev)); SFX.cash();
    if ((c.type === 'old' || c.type === 'rally' || c.type === 'wedding') && c.pat/c.max > .5){
      const tip = 10 + Math.round(rnd(0,20)); s.money += tip; s.today.tips += tip;
      setTimeout(()=>floatAt(1,'lane'+i,t('tipF',{x:eur(tip)})), 350);
    }
    if (c.type === 'police') policeCheck();
    else if (c.type !== 'thief') fuelReview(c);
    carLeaves(i, true);
  }
}
function carLeaves(i, happy, key){
  const c = pumps[i]; if (!c) return; c.leaving = true;
  if (!happy){ s.today.lost++; floatAt(1,'lane'+i,t('gone'),true); if (c.type !== 'police' && c.type !== 'thief') review(1, key || 'rv_gone') }
  setTimeout(()=>{ if (pumps[i] === c) pumps[i] = null }, 700);
  if (!happy) return;
  if (s.upg.shop && Math.random() < .25 + .08*s.rating && queue.length < 5) setTimeout(addShopper, 1200);
  // dirty toilets scare people away; a cleaner (or you) keeps them usable
  if (s.upg.wc && Math.random() < (WC[s.upg.wc].ch + (c.type === 'truck' ? .3 : 0))*(.35 + .65*s.wcClean)) setTimeout(()=>{
    if (paused) return; const W = WC[s.upg.wc]; s.money += W.fee; s.today.wc += W.fee; s.today.wcN++; s.wcClean = Math.max(0, s.wcClean - .05);
    if (W.shower && Math.random() < (c.type === 'truck' ? .25 : .03)){ s.money += W.shower; s.today.sh += W.shower; s.today.shN++; s.wcClean = Math.max(0, s.wcClean - .08) }
    if (s.wcClean < .35){ if (Math.random() < .4) review(1,'rv_wcdirty') }
    else if (s.wcClean > .6 && Math.random() < .25) review(5,'rv_wc');
  }, 1500);
  if (s.upg.wash && (c.type === 'car' || c.type === 'old') && washQ.length < 4 && Math.random() < .15 + .04*s.rating)
    setTimeout(()=>{ if (!paused) washQ.push({id:++uid, type:c.type, model:c.model, color:c.color, pat:40}) }, 900);
}

/* ================= SHOP ================= */
function addShopper(){
  if (paused) return;
  const pool = s.unlocked.map(id=>PROD[id]);
  const n = 1 + (Math.random()<.45) + (Math.random()<.2), items = [];
  for (let k=0;k<n;k++){
    let r = Math.random()*pool.reduce((a,p)=>a+p.w,0);
    for (const p of pool){ if ((r -= p.w) <= 0){ items.push({p:p.id, got:false}); break } }
  }
  const pat = rnd(30,42);
  queue.push({id:++uid, items, pat, max:pat, skin:pick(SKIN), shirt:pick(CAR_COLORS)});
}
function pickItem(pid, el){
  const c = queue[0];
  if (!c){ toast(t('noCustomer')); return }
  const it = c.items.find(x=>x.p===pid && !x.got);
  if (!it){ el && shake(el); SFX.bad(); return }
  if ((s.stock[pid]||0) <= 0){ toast(t('soldOut',{p:pN(pid)}), true); SFX.bad(); return }
  s.stock[pid]--; it.got = true; SFX.pick();
}
function custStatus(c){
  const pending = c.items.filter(x=>!x.got), got = c.items.filter(x=>x.got);
  return {ready: pending.every(x=>(s.stock[x.p]||0)<=0), got, pending, total: got.reduce((a,x)=>a+PROD[x.p].price,0)};
}
function charge(){
  const c = queue[0]; if (!c) return;
  const st = custStatus(c); if (!st.ready) return;
  queue.shift();
  if (!st.got.length){ s.today.lost++; review(1,'rv_soldout'); floatAt(2,'counter',t('soldOutF'),true); return }
  review(st.pending.length ? 3 : c.pat/c.max > .4 ? 5 : 4, st.pending.length ? 'rv_soldout' : 'rv_shopok');
  s.money += st.total; s.today.shop += st.total; s.today.shoppers++;
  st.got.forEach(x=>book(s.today.ps, x.p, 1, PROD[x.p].price, prodCost(x.p)));
  floatAt(2,'counter','+'+eur(st.total)); SFX.cash();
}
function autoServe(){
  const c = queue[0]; if (!c) return;
  c.items.forEach(x=>{ if (!x.got && (s.stock[x.p]||0)>0){ s.stock[x.p]--; x.got = true } });
  charge();
}

/* ================= OFFICE ================= */
function buyFuel(id, full){
  const room = Math.floor(tankMax(s.upg.tank) - s.tank[id]);
  if (room <= 0){ toast(t('tankFull')); return }
  // "Fill" buys as much as fits in the tank and the budget
  const L = full ? Math.min(room, Math.floor(s.money/fuelCost(id))) : Math.min(500, room);
  if (L <= 0){ toast(t('notEnough'), true); SFX.bad(); return }
  if (spend(L*fuelCost(id))){ s.tank[id] += L; book(s.today.fb, id, L, L*fuelCost(id)); toast(t('delivered',{l:fmtL(L), f:fN(id)})) }
}
function buyBox(id){ const p = PROD[id]; if (spend(p.box*prodCost(id))){ book(s.today.pb, id, p.box, p.box*prodCost(id)); s.stock[id] = (s.stock[id]||0) + p.box; toast(t('boxOn',{n:p.box, p:pN(id)})) } }
function signDeal(id){
  const d = DEAL[id]; if (!s.offers.includes(id) || !spend(d.fee)) return;
  s.today.dl += d.fee;
  s.offers = s.offers.filter(x=>x!==id);
  if (d.kind === 'unlock'){ s.unlocked.push(d.product); s.stock[d.product] = 0; toast(t('dealUnlock',{p:pN(d.product)})) }
  else { s.active.push({id, days:d.days}); toast(t('dealSigned',{w:d.who})) }
}
let fireArm = null;
function hire(id){
  const p = s.applicants.find(x=>x.id===id); if (!p || staffOf(p.role).length >= STAFF_MAX[p.role]) return;
  const fee = hireFee(p); if (!spend(fee)) return;
  s.today.st += fee; p.since = s.day; s.staff.push(p); s.applicants = s.applicants.filter(x=>x!==p);
  if (p.role === 'analyst'){ s.autoPrice = true; anaAcc = 15 }
  if (p.role === 'manager') s.autoStock = true;
  toast(t('hired',{n:pname(p)}));
}
function fire(id){
  const p = s.staff.find(x=>x.id===id); if (!p) return;
  if (fireArm !== id){ fireArm = id; return }
  fireArm = null; if (!spend(p.wage)) return;
  s.today.st += p.wage; s.staff = s.staff.filter(x=>x!==p);
  toast(t('fired',{n:pname(p)}));
}
/* ---------- office staff: analyst & stock manager ---------- */
function analystRun(){
  const a = staffOf('analyst')[0]; if (!a || s.autoPrice === false) return;
  const noise = [.035,.015,0][a.tier-1];
  let changed = false;
  FUELS.forEach(f=>{
    const m = s.market[f.id], c = fuelCost(f.id);
    // drivers stop less often the pricier you are; find the price with the best profit per passing car
    let best = 1, bv = -1e9;
    for (let r = .9; r <= 1.12; r += .0025){
      const p = m*r; if (p < c + .02) continue;
      const v = Math.min(1, Math.max(.03, 1-(r-.9)*2.5))*(p - c) - (r > 1.03 ? (r-1.03)*.15*m : 0); // keeps reviews friendly
      if (v > bv){ bv = v; best = r }
    }
    const r = Math.min(1.12, best + rnd(-noise, noise));
    const np = Math.min(3.999, Math.max(.999, Math.floor(m*r*100)/100 + .009));
    if (Math.abs(np - s.price[f.id]) > .0005){ s.price[f.id] = Math.round(np*1e5)/1e5; changed = true }
  });
  if (changed) s.today.ana++;
}
function managerRun(){
  const g = staffOf('manager')[0]; if (!g || s.autoStock === false) return;
  const k = g.tier-1, th = SPEED.manager[k]/100, target = [.6,.85,1][k], shelfMin = [.25,.4,.5][k], boxes = [1,1,2][k];
  const reserve = billTotal() + 200, mx = tankMax(s.upg.tank), got = [];
  FUELS.forEach(f=>{
    if (s.tank[f.id] >= mx*th) return;
    const c = fuelCost(f.id);
    const L = Math.min(Math.floor(mx*target - s.tank[f.id]), Math.floor((s.money - reserve)/c));
    if (L < 100) return;
    s.money -= L*c; s.today.spent += L*c; s.tank[f.id] += L; book(s.today.fb, f.id, L, L*c); s.today.mgr++;
    toast(t('mgrFuel',{n:pname(g), l:fmtL(L), f:fN(f.id)}));
  });
  if (s.upg.shop) s.unlocked.forEach(id=>{
    const p = PROD[id]; if ((s.stock[id]||0) >= p.box*shelfMin) return;
    const q = boxes*p.box, cost = q*prodCost(id); if (s.money - cost < reserve) return;
    s.money -= cost; s.today.spent += cost; s.stock[id] = (s.stock[id]||0) + q; book(s.today.pb, id, q, cost); s.today.mgr++; got.push(pN(id));
  });
  if (got.length) toast(t('mgrGoods',{n:pname(g), p:got.join(', ')}));
}
function buyBig(id){
  const u = BIG.find(x=>x.id===id), l = s.upg[id]; if (l >= u.costs.length) return;
  if (bigArm !== id){ bigArm = id; return }
  bigArm = null; if (!spend(u.costs[l])) return;
  s.today.up += u.costs[l]; s.upg[id]++;
  if (id === 'station'){ rollMarket(); toast(t('stOpened',{n:t('st_'+STATIONS[s.upg.station].id)})) }
  else if (id === 'shop'){ toast(t('shopOpened')); rollApplicants() }
  else if (id === 'wc'){ toast(t('wcOpened',{n:t('u_wc'+s.upg.wc)})); rollApplicants() }
  else toast(t('washOpened',{n:t('u_wash'+s.upg.wash)}));
  SFX.day();
}
function buyUpg(id){
  const u = UPG.find(x=>x.id===id), l = s.upg[id];
  if (l >= u.costs.length) return;
  if (spend(u.costs[l])){ s.today.up += u.costs[l]; s.upg[id]++; toast(t('upgraded',{u:t('u_'+id)})) }
}
function rollOffers(){
  const avail = DEALS.filter(d => !(d.kind==='unlock' && s.unlocked.includes(d.product)) && !s.active.some(a=>a.id===d.id)
    && (s.upg.shop || (d.kind !== 'unlock' && !(d.targets||[]).some(x=>PROD[x])))).map(d=>d.id);
  const out = [];
  while (out.length < 3 && avail.length) out.push(avail.splice(Math.floor(Math.random()*avail.length),1)[0]);
  s.offers = out;
}
const isTaxDay = d => d % TAX_EVERY === 0;
function endDay(){
  if (s.sideOk && s.sideOk.food){ s.money += 30; s.today.rent = 30 } // food truck pays for its spot
  const td = s.today, sales = (td.rent||0) + td.fuel + td.shop + (td.wash||0) + (td.tips||0) + (td.reward||0) + (td.wc||0) + (td.sh||0), bill = billTotal(), pre = sales - td.spent - bill;
  s.taxBase += pre;
  let tax = 0;
  if (isTaxDay(s.day)){ tax = Math.max(0, s.taxBase)*TAX_RATE; s.taxBase = 0 }
  // loan payments
  const hadLoan = s.loan ? s.loan.type : null;
  let loanPay = 0, loanIdx = '';
  if (s.loan && s.loan.type === 'month'){
    loanPay = s.loan.daily; s.loan.paid++; loanIdx = `${s.loan.paid}/${s.loan.n}`;
    if (s.loan.paid >= s.loan.n){ s.loan = null; toast(t('loanDone')) }
  } else if (s.loan && s.loan.type === 'day'){ loanPay = s.loan.repay; s.loan = null }
  s.money -= bill + tax + loanPay;
  s.totals.cars += td.cars; s.totals.sales += sales;
  const profit = pre - tax - loanPay;
  s.history.unshift({day:s.day, sales, spent:td.spent, bills:bill + loanPay, tax, profit});
  s.history = s.history.slice(0,7);
  s.receipt = {day:s.day, name:s.name, fs:td.fs, ps:td.ps, fb:td.fb, pb:td.pb, up:td.up||0, dl:td.dl||0, st:td.st||0, loanIn:td.loanIn||0, ws:td.ws||{}, tips:td.tips||0, fine:td.fine||0, theft:td.theft||{}, rating:s.rating, fame:s.fame, ana:td.ana||0, mgr:td.mgr||0, ext:td.ext||0, reward:td.reward||0, wc:td.wc||0, wcN:td.wcN||0, sh:td.sh||0, shN:td.shN||0, rent:td.rent||0, safety:td.safety||0, repair:td.repair||0,
    bills:bills(), tax, loanPay, loanType:hadLoan, loanIdx, end:s.money, cars:td.cars, lost:td.lost};
  const broke = s.money < 0;
  SFX.day();
  anaAcc = 15; // analyst re-checks prices first thing in the morning
  s.fame = Math.max(.05, s.fame*.97); // people slowly forget a station nobody talks about
  s.day++; s.t = 0; s.today = blankDay();
  s.active.forEach(a=>a.days--); s.active = s.active.filter(a=>a.days>0);
  if (s.day % 7 === 1) newWeek(); else rollMarket();
  rollOffers(); rollApplicants();
  if (broke && hadLoan){ gameOver(hadLoan === 'day' ? 'overDay' : 'overLoan'); return }
  if (broke) s.bankPending = true;
  s.receiptPending = true;
  save(); nextPopup();
}

/* ================= LOOP ================= */
function tick(dt){
  s.t += dt; if (s.t >= DAY) endDay();
  if (Math.random() < .3*trafficMult()*dt) carPasses();
  if (hold){
    const c = pumps[hold.i];
    if (!c || c.id !== hold.car || c.leaving) hold = null;
    else { pumpLiters(hold.i, holdRate()*dt); SFX.pump() }
  }
  pumps.forEach((c,i)=>{
    if (!c || c.leaving) return;
    const ar = attRate(); if (ar) pumpLiters(i, ar*dt);
    if (pumps[i] !== c || c.leaving) return;
    c.pat -= dt;
    if (c.pat <= 0){ if (c.type === 'thief') steal(i, c); else { if (c.type === 'police') policeCheck(); carLeaves(i, false) } }
  });
  queue.forEach(c=>c.pat -= dt*(c===queue[0]?1:.5));
  if (queue[0] && queue[0].pat <= 0){ queue.shift(); s.today.lost++; review(1,'rv_waitshop'); floatAt(2,'counter',t('leftShop'),true) }
  const cr = cashRate(); if (cr){ cashAcc += dt*cr; if (cashAcc >= 1){ cashAcc = 0; autoServe() } }
  const cl = s.upg.wc && staffOf('cleaner')[0]; if (cl) s.wcClean = Math.min(1, s.wcClean + SPEED.cleaner[cl.tier-1]/100*.02*dt);
  storyTick(); if (paused) return;
  anaAcc += dt; if (anaAcc >= 15){ anaAcc = 0; analystRun() }   // 15 s = one in-game hour
  mgrAcc += dt; if (mgrAcc >= 5){ mgrAcc = 0; managerRun() }
  if (s.upg.wash){
    const W = WASH[s.upg.wash];
    if (!washCur && washQ.length){ washCur = washQ.shift(); washCur.prog = 0 }
    if (washCur){
      washCur.prog += dt;
      if (washCur.prog >= W.dur){
        s.money += W.price; s.today.wash += W.price; book(s.today.ws, 'wash', 1, W.price, 0);
        review(5,'rv_wash'); floatAt(1,'washCard','+'+eur(W.price)); SFX.cash(); washCur = null;
      }
    }
    washQ.forEach(c=>c.pat -= dt);
    if (washQ.some(c=>c.pat <= 0)) washQ = washQ.filter(c=>{ if (c.pat <= 0){ review(2,'rv_washwait'); return false } return true });
  }
  render();
}

/* ================= RENDER ================= */
function setHTML(el, key, html){ if (keys[key] !== html){ keys[key] = html; el.innerHTML = html } }
function priceParts(p){ const v = p*cur().r; if (cur().r >= 10) return [decL(v,2), '']; const th = Math.floor(v*1000+1e-6); return [decL(Math.floor(th/10)/100,2), th%10] }
function patColor(r){ return r>.5?'var(--good)':r>.25?'var(--warn)':'var(--bad)' }
const WHEEL = x => `<circle cx="${x}" cy="52" r="11" fill="#1C2230"/><circle cx="${x}" cy="52" r="4" fill="#BCC3CC"/>`;
const WHEEL_BIG = x => `<circle cx="${x}" cy="51" r="13" fill="#1C2230"/><circle cx="${x}" cy="51" r="5" fill="#BCC3CC"/>`;
/* ---------- car models (all face left, front light at the left) ---------- */
const BODY = 'stroke="#1C2230" stroke-width="4" stroke-linejoin="round"';
const GLASS = 'fill="#CFE9F7" stroke="#1C2230" stroke-width="3" stroke-linejoin="round"';
const LIGHT = (x,y,w=8,h=5) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2" fill="#FFE27A" stroke="#1C2230" stroke-width="2"/>`;
const svgCar = (inner, vb='0 0 164 70') => `<svg class="car" viewBox="${vb}" aria-hidden="true">${inner}</svg>`;
const MODELS = {
  sedan:{w:3, need:[30,55], svg:col=>carSVG(col)},
  hatch:{w:3, need:[25,40], fuel:{e10:.7,dsl:.2,plus:.1}, svg:col=>svgCar(
    `<path d="M14 50 L16 36 Q20 29 32 28 L48 27 L64 13 Q68 10 74 10 L108 10 Q118 10 124 18 L132 30 Q140 34 140 42 L140 50 Z" fill="${col}" ${BODY}/>
     <path d="M58 28 L70 16 L88 16 L88 28 Z M94 28 L94 16 L108 16 Q114 16 118 22 L122 28 Z" ${GLASS}/>${LIGHT(16,37)}${WHEEL(38)}${WHEEL(118)}`)},
  kombi:{w:2, need:[35,60], svg:col=>svgCar(
    `<path d="M8 50 L12 35 Q16 28 30 27 L50 26 L66 11 Q70 8 76 8 L142 8 Q150 8 153 16 L158 30 L158 50 Z" fill="${col}" ${BODY}/>
     <path d="M58 27 L72 14 L94 14 L94 27 Z M100 27 L100 14 L122 14 L122 27 Z M128 27 L128 14 L141 14 Q146 14 148 20 L150 27 Z" ${GLASS}/>
     <path d="M76 4 H140" stroke="#1C2230" stroke-width="3" stroke-linecap="round"/>${LIGHT(10,36)}${WHEEL(40)}${WHEEL(128)}`)},
  suv:{w:2, need:[45,70], svg:col=>svgCar(
    `<path d="M6 50 V32 Q6 24 18 22 L40 21 L56 7 Q59 5 64 5 L132 5 Q140 5 144 11 L154 24 Q158 28 158 36 V50 Z" fill="${col}" ${BODY}/>
     <path d="M50 22 L62 11 L92 11 L92 22 Z M98 22 L98 11 L130 11 Q135 11 138 15 L144 22 Z" ${GLASS}/>
     <path d="M66 1 H130" stroke="#1C2230" stroke-width="3" stroke-linecap="round"/><rect x="4" y="44" width="156" height="5" fill="#4A5568"/>${LIGHT(8,29,9,6)}${WHEEL_BIG(38)}${WHEEL_BIG(128)}`)},
  van:{w:1, need:[50,80], fuel:{e10:.2,dsl:.75,plus:.05}, svg:col=>svgCar(
    `<path d="M6 50 V28 Q8 14 22 12 L32 4 H150 Q158 4 158 12 V50 Z" fill="${col}" ${BODY}/>
     <path d="M14 28 L26 12 L44 12 L44 28 Z" ${GLASS}/><path d="M52 12 H86 V26 H52 Z M94 12 H128 V26 H94 Z" ${GLASS}/>
     <path d="M90 30 V48 M50 30 V48" stroke="#1C2230" stroke-width="2.5"/>${LIGHT(8,34)}${WHEEL(34)}${WHEEL(128)}`)},
  pickup:{w:1, need:[50,75], fuel:{e10:.25,dsl:.7,plus:.05}, svg:col=>svgCar(
    `<path d="M6 50 V34 Q6 26 18 25 L44 24 L58 8 Q61 6 66 6 L96 6 Q102 6 102 12 V26 H158 V50 Z" fill="${col}" ${BODY}/>
     <path d="M52 25 L64 12 L94 12 L94 25 Z" ${GLASS}/><path d="M108 26 V18 H156 V26" fill="none" stroke="#1C2230" stroke-width="3"/>
     <path d="M106 30 V46" stroke="#1C2230" stroke-width="2.5"/>${LIGHT(8,32)}${WHEEL_BIG(36)}${WHEEL_BIG(130)}`)},
  sports:{w:1, need:[35,55], fuel:{e10:.25,dsl:.05,plus:.7}, svg:col=>svgCar(
    `<path d="M4 50 L6 42 Q10 36 26 34 L56 30 L76 19 Q82 16 92 16 L114 16 Q124 16 132 23 L146 32 Q158 34 160 42 L160 50 Z" fill="${col}" ${BODY}/>
     <path d="M70 30 L84 21 L112 21 Q120 21 126 26 L130 30 Z" ${GLASS}/><path d="M146 31 L158 25 L160 31" fill="${col}" stroke="#1C2230" stroke-width="3" stroke-linejoin="round"/>
     <rect x="6" y="38" width="14" height="4" rx="2" fill="#FFE27A" stroke="#1C2230" stroke-width="2"/><path d="M60 40 H120" stroke="#1C2230" stroke-width="2" opacity=".5"/>${WHEEL(36)}${WHEEL(130)}`)},
  micro:{w:1, need:[15,25], fuel:{e10:.8,dsl:.1,plus:.1}, svg:col=>svgCar(
    `<path d="M30 50 L30 34 Q30 18 48 12 L64 8 H104 Q118 8 120 22 L122 50 Z" fill="${col}" ${BODY}/>
     <path d="M42 30 Q44 17 62 14 L82 14 L82 30 Z M88 14 L106 14 Q112 14 114 22 L114 30 L88 30 Z" ${GLASS}/>
     <path d="M30 36 H122" stroke="#1C2230" stroke-width="2.5"/>${LIGHT(30,38,7,5)}${WHEEL(48)}${WHEEL(106)}`)},
  cabrio:{w:1, need:[25,45], fuel:{e10:.5,dsl:.1,plus:.4}, svg:col=>svgCar(
    `<rect x="78" y="14" width="9" height="16" rx="3" fill="#4A5568" stroke="#1C2230" stroke-width="2.5"/><rect x="104" y="14" width="9" height="16" rx="3" fill="#4A5568" stroke="#1C2230" stroke-width="2.5"/>
     <circle cx="70" cy="18" r="7" fill="#F2C9A0" stroke="#1C2230" stroke-width="2.5"/><path d="M63 16 Q70 8 77 16" fill="#7A4B2E" stroke="#1C2230" stroke-width="2"/>
     <path d="M8 50 L12 36 Q16 29 30 28 L54 27 L60 30 L134 30 Q152 30 158 40 L158 50 Z" fill="${col}" ${BODY}/>
     <path d="M52 28 L62 13 L67 14 L59 29 Z" ${GLASS}/>${LIGHT(10,37)}${WHEEL(40)}${WHEEL(126)}`)},
};
function pickModel(){ const e = Object.entries(MODELS); let r = Math.random()*e.reduce((a,[,m])=>a+m.w,0); for (const [k,m] of e){ if ((r -= m.w) <= 0) return k } return 'sedan' }
function vehicleSVG(c){
  if (c.type === 'truck') return `<svg class="car truck" viewBox="0 0 210 66" aria-hidden="true"><rect x="62" y="4" width="144" height="44" rx="4" fill="#F4F6F8" stroke="#1C2230" stroke-width="4"/><path d="M78 18 H192 M78 34 H192" stroke="#BCC3CC" stroke-width="3"/><path d="M6 50 V30 Q6 16 20 14 L50 12 Q58 12 58 22 V50 Z" fill="${c.color}" stroke="#1C2230" stroke-width="4" stroke-linejoin="round"/><path d="M14 32 L20 20 H46 V32 Z" fill="#CFE9F7" stroke="#1C2230" stroke-width="3" stroke-linejoin="round"/><rect x="6" y="38" width="7" height="6" rx="2" fill="#FFE27A" stroke="#1C2230" stroke-width="2"/><rect x="4" y="46" width="204" height="6" fill="#1C2230"/>${[30,96,124,180].map(WHEEL).join('')}</svg>`;
  if (c.type === 'old') return `<svg class="car" viewBox="0 0 164 70" aria-hidden="true"><path d="M6 50 Q4 38 18 36 L30 34 Q34 22 48 22 L58 22 Q66 8 86 8 L100 8 Q116 8 124 22 L136 24 Q156 26 158 44 L158 50 Z" fill="${c.color}" stroke="#1C2230" stroke-width="4" stroke-linejoin="round"/><path d="M66 24 Q72 14 86 14 L92 14 L92 24 Z M98 24 L98 14 L102 14 Q114 14 118 24 Z" fill="#CFE9F7" stroke="#1C2230" stroke-width="3" stroke-linejoin="round"/><rect x="2" y="42" width="16" height="6" rx="3" fill="#E6E8EB" stroke="#1C2230" stroke-width="2"/><circle cx="20" cy="36" r="5" fill="#FFE27A" stroke="#1C2230" stroke-width="2"/><circle cx="40" cy="52" r="12" fill="#1C2230"/><circle cx="40" cy="52" r="7" fill="#fff"/><circle cx="40" cy="52" r="3" fill="#BCC3CC"/><circle cx="126" cy="52" r="12" fill="#1C2230"/><circle cx="126" cy="52" r="7" fill="#fff"/><circle cx="126" cy="52" r="3" fill="#BCC3CC"/></svg>`;
  if (c.type === 'police') return carSVG('#FFFFFF', '#CFE9F7', `<path d="M10 40 H156" stroke="#1F5FBF" stroke-width="7"/><rect class="siren" x="84" y="1" width="24" height="8" rx="2" fill="#E23B36" stroke="#1C2230" stroke-width="2"/>`);
  if (c.type === 'thief') return carSVG('#2B2F36', '#4A5568');
  if (c.type === 'taxi') return carSVG('#F2C200', '#CFE9F7', `<path d="M14 42 H154" stroke="#1C2230" stroke-width="4" stroke-dasharray="6 6"/><rect x="84" y="0" width="28" height="10" rx="2" fill="#fff" stroke="#1C2230" stroke-width="2"/><text x="98" y="8" text-anchor="middle" fill="#1C2230" style="font:bold 7px Arial,sans-serif">TAXI</text>`);
  if (c.type === 'rally') return svgCar(
    `<path d="M4 50 L6 42 Q10 36 26 34 L56 30 L76 19 Q82 16 92 16 L114 16 Q124 16 132 23 L146 32 Q158 34 160 42 L160 50 Z" fill="${c.color}" ${BODY}/>
     <path d="M8 44 H158" stroke="#fff" stroke-width="5"/><path d="M70 30 L84 21 L112 21 Q120 21 126 26 L130 30 Z" ${GLASS}/>
     <path d="M146 31 L158 24 L160 31" fill="${c.color}" stroke="#1C2230" stroke-width="3" stroke-linejoin="round"/><path d="M92 16 L96 10 H108 L110 16" fill="#2B2F36" stroke="#1C2230" stroke-width="2"/>
     <circle cx="56" cy="40" r="9" fill="#fff" stroke="#1C2230" stroke-width="2.5"/><text x="56" y="44" text-anchor="middle" fill="#1C2230" style="font:bold 11px Arial,sans-serif">27</text>
     <rect x="6" y="38" width="14" height="4" rx="2" fill="#FFE27A" stroke="#1C2230" stroke-width="2"/>${WHEEL(36)}${WHEEL(130)}`);
  if (c.type === 'wedding') return carSVG('#FFFFFF', '#CFE9F7', `<path d="M18 34 L70 13 M146 34 L118 13" stroke="#F06292" stroke-width="3"/>
     <path d="M28 31 l-9 -6 v12 z M28 31 l9 -6 v12 z" fill="#F06292" stroke="#1C2230" stroke-width="1.5"/><circle cx="28" cy="31" r="3" fill="#F06292" stroke="#1C2230" stroke-width="1.5"/>
     <circle cx="86" cy="7" r="4.5" fill="#F8BBD0" stroke="#1C2230" stroke-width="1.5"/><circle cx="97" cy="5" r="4.5" fill="#fff" stroke="#1C2230" stroke-width="1.5"/><circle cx="108" cy="7" r="4.5" fill="#F8BBD0" stroke="#1C2230" stroke-width="1.5"/>`);
  if (c.type === 'camper') return `<svg class="car truck" viewBox="0 -12 210 78" aria-hidden="true">
     <path d="M6 50 V30 Q8 18 22 16 L40 14 V8 Q40 2 46 2 H200 Q206 2 206 8 V50 Z" fill="${c.color}" ${BODY}/>
     <path d="M12 30 L22 20 L38 20 L38 30 Z" ${GLASS}/><rect x="56" y="12" width="36" height="18" rx="3" ${GLASS}/><rect x="150" y="12" width="40" height="18" rx="3" ${GLASS}/>
     <rect x="104" y="10" width="28" height="38" rx="2" fill="#FFF4D6" stroke="#1C2230" stroke-width="3"/>
     <path d="M44 38 H206" stroke="#F2B705" stroke-width="5"/><path d="M44 44 H206" stroke="#E23B36" stroke-width="3"/>
     <path d="M178 2 V-4" stroke="#1C2230" stroke-width="3"/><rect x="168" y="-12" width="20" height="10" rx="2" fill="#2B2F36" stroke="#1C2230" stroke-width="2"/><circle cx="185" cy="-7" r="3" fill="#36AEE0"/>
     ${LIGHT(8,34)}<rect x="4" y="46" width="204" height="6" fill="#1C2230"/>${WHEEL(34)}${WHEEL(176)}</svg>`;
  if (c.type === 'firetruck') return `<svg class="car truck" viewBox="0 -10 210 76" aria-hidden="true">
     <rect x="44" y="8" width="162" height="42" rx="4" fill="${c.color}" ${BODY}/>
     <path d="M6 50 V28 Q6 14 20 12 L48 10 V50 Z" fill="${c.color}" ${BODY}/><path d="M12 28 L18 18 L42 18 L42 28 Z" ${GLASS}/>
     <path d="M60 14 V30 M90 14 V30 M120 14 V30 M150 14 V30 M180 14 V30" stroke="#B3262E" stroke-width="2.5"/><path d="M44 36 H206" stroke="#fff" stroke-width="5"/>
     <path d="M56 0 H200 M56 6 H200" stroke="#BCC3CC" stroke-width="3"/><path d="M66 0 V6 M82 0 V6 M98 0 V6 M114 0 V6 M130 0 V6 M146 0 V6 M162 0 V6 M178 0 V6 M194 0 V6" stroke="#BCC3CC" stroke-width="2"/>
     <rect class="siren2" x="16" y="3" width="22" height="8" rx="2" fill="#1F5FBF" stroke="#1C2230" stroke-width="2"/>
     ${LIGHT(8,36)}<rect x="4" y="46" width="204" height="6" fill="#1C2230"/>${WHEEL(30)}${WHEEL(150)}${WHEEL(180)}</svg>`;
  if (c.type === 'foodtruck') return `<svg class="car truck" viewBox="0 0 210 66" aria-hidden="true">
     <rect x="42" y="8" width="164" height="44" rx="6" fill="${c.color}" ${BODY}/>
     <path d="M6 50 V32 Q6 20 18 18 L44 16 V50 Z" fill="${c.color}" ${BODY}/><path d="M12 32 L18 22 H38 V32 Z" ${GLASS}/>
     <rect x="70" y="18" width="84" height="24" rx="2" fill="#FFF4D6" stroke="#1C2230" stroke-width="3"/>
     <path d="M64 18 L160 18 L154 4 L70 4 Z" fill="#E23B36" stroke="#1C2230" stroke-width="3" stroke-linejoin="round"/>
     <path d="M86 5 L84 17 M102 5 L102 17 M118 5 L120 17 M134 5 L138 17" stroke="#fff" stroke-width="6"/>
     <rect x="164" y="18" width="34" height="24" rx="3" fill="#2B2F36" stroke="#1C2230" stroke-width="2"/><path d="M169 25 H192 M169 31 H186 M169 37 H190" stroke="#fff" stroke-width="2"/>
     <circle cx="96" cy="32" r="6" fill="#C0392B"/><circle cx="118" cy="32" r="6" fill="#F2B705"/>
     ${LIGHT(8,36)}<rect x="4" y="46" width="204" height="6" fill="#1C2230"/>${WHEEL(30)}${WHEEL(176)}</svg>`;
  return (MODELS[c.model] || MODELS.sedan).svg(c.color);
}
function carSVG(col, win, extra){
  return `<svg class="car" viewBox="0 0 164 70" aria-hidden="true"><path d="M8 50 L12 35 Q16 28 30 27 L50 26 L68 12 Q72 9 78 9 L114 9 Q122 9 128 15 L142 28 Q156 30 158 41 L158 50 Z" fill="${col}" stroke="#1C2230" stroke-width="4" stroke-linejoin="round"/>${extra||''}<path d="M60 27 L74 15 L94 15 L94 27 Z M100 27 L100 15 L116 15 Q120 15 124 19 L132 27 Z" fill="${win||'#CFE9F7'}" stroke="#1C2230" stroke-width="3" stroke-linejoin="round"/><rect x="10" y="36" width="8" height="5" rx="2" fill="#FFE27A" stroke="#1C2230" stroke-width="2"/><circle cx="40" cy="52" r="11" fill="#1C2230"/><circle cx="40" cy="52" r="4" fill="#BCC3CC"/><circle cx="126" cy="52" r="11" fill="#1C2230"/><circle cx="126" cy="52" r="4" fill="#BCC3CC"/></svg>`;
}
function bgArt(tier){
  const S = 'stroke="#1C2230" stroke-width="3"';
  if (tier === 1){
    const B = [[-6,120,60,'#7D8BA6'],[52,92,54,'#9AA6BD'],[104,156,46,'#6C7A96'],[148,112,62,'#A9B4C8'],[208,172,50,'#7D8BA6'],[256,100,58,'#8F9CB5'],[312,142,48,'#6C7A96'],[358,108,52,'#9AA6BD']];
    let g = '';
    B.forEach(([x,h,w,col],i)=>{
      const y = 300 - h; g += `<rect x="${x}" y="${y}" width="${w}" height="${h+4}" fill="${col}" ${S}/>`;
      for (let r=0, yy=y+12; yy < 286; r++, yy += 18) for (let c=0, xx=x+8; xx < x+w-10; c++, xx += 14)
        g += `<rect x="${xx}" y="${yy}" width="7" height="9" fill="${(i*7+r*3+c*5)%4===0?'#FFE9A0':'#5C6A85'}"/>`;
    });
    return `<svg viewBox="0 0 400 300" preserveAspectRatio="xMidYMax meet" aria-hidden="true"><path d="M0 220 V150 H30 V120 H60 V160 H120 V110 H150 V140 H200 V100 H240 V150 H300 V125 H340 V160 H400 V220Z" fill="#B9D3E3"/><ellipse cx="300" cy="50" rx="30" ry="11" fill="#fff" ${S}/>${g}</svg>`;
  }
  if (tier === 2){
    return `<svg viewBox="0 0 400 300" preserveAspectRatio="xMidYMax meet" aria-hidden="true"><circle cx="300" cy="140" r="44" fill="#FFD27A"/><path d="M0 210 Q70 170 150 196 T300 186 T400 194 V300 H0Z" fill="#6B4C8A" ${S}/>
      <g ${S}><rect x="36" y="188" width="22" height="120" fill="#9AA3AE"/><rect x="190" y="188" width="22" height="120" fill="#9AA3AE"/><rect x="342" y="188" width="22" height="120" fill="#9AA3AE"/><rect x="-10" y="168" width="420" height="22" fill="#BCC3CC"/></g>
      <path d="M-10 160 H410" stroke="#1C2230" stroke-width="3"/><path d="M0 160 V168 M30 160 V168 M60 160 V168 M90 160 V168 M120 160 V168 M150 160 V168 M180 160 V168 M210 160 V168 M240 160 V168 M270 160 V168 M300 160 V168 M330 160 V168 M360 160 V168 M390 160 V168" stroke="#1C2230" stroke-width="2"/>
      <g class="hwy-car"><rect x="0" y="146" width="40" height="14" rx="4" fill="#E23B36" ${S}/><rect x="10" y="140" width="18" height="8" rx="2" fill="#CFE9F7" stroke="#1C2230" stroke-width="2"/></g>
      <g ${S}><path d="M70 300 V70 Q70 56 84 56 H96" fill="none"/><rect x="92" y="52" width="16" height="7" rx="2" fill="#FFE27A"/><path d="M330 300 V80 Q330 66 316 66 H304" fill="none"/><rect x="290" y="62" width="16" height="7" rx="2" fill="#FFE27A"/></g>
      <g><path d="M16 168 V128 M62 168 V128" stroke="#1C2230" stroke-width="4"/><rect x="6" y="88" width="66" height="44" rx="6" fill="#1F5FBF" stroke="#fff" stroke-width="3"/><rect x="6" y="88" width="66" height="44" rx="6" fill="none" stroke="#1C2230" stroke-width="2"/><text x="39" y="118" text-anchor="middle" fill="#fff" style="font:20px Bungee,'Arial Black',sans-serif">A 7</text></g></svg>`;
  }
  return `<svg viewBox="0 0 400 300" preserveAspectRatio="xMidYMax meet" aria-hidden="true"><circle cx="335" cy="64" r="24" fill="#FFE27A" ${S}/><ellipse cx="70" cy="74" rx="34" ry="12" fill="#fff" ${S}/><ellipse cx="240" cy="46" rx="26" ry="10" fill="#fff" ${S}/>
    <path d="M0 225 Q90 180 190 212 T400 200 V300 H0Z" fill="#7CC576" ${S}/>
    <g ${S}><path d="M356 214 L365 160 L374 214Z" fill="#fff"/><g transform="translate(365 160)"><g class="spin"><path d="M0 0 V-36 M0 0 L31 18 M0 0 L-31 18" stroke-width="5"/></g><circle r="4" fill="#E23B36"/></g></g>
    <path d="M0 262 Q130 232 250 256 T400 250 V300 H0Z" fill="#5DB35A" ${S}/>
    <g fill="#E9D8B4" ${S}>${Array.from({length:15},(_,k)=>`<rect x="${k*28+4}" y="270" width="8" height="34"/>`).join('')}</g><path d="M0 282 H400" stroke="#1C2230" stroke-width="3"/></svg>`;
}
function personSVG(skin, shirt){
  return `<svg viewBox="0 0 78 120" aria-hidden="true"><path d="M8 120 Q8 70 39 68 Q70 70 70 120 Z" fill="${shirt}" stroke="#1C2230" stroke-width="4"/><circle cx="39" cy="40" r="24" fill="${skin}" stroke="#1C2230" stroke-width="4"/><circle cx="31" cy="38" r="3" fill="#1C2230"/><circle cx="47" cy="38" r="3" fill="#1C2230"/><path d="M31 50 Q39 55 47 50" stroke="#1C2230" stroke-width="3" fill="none" stroke-linecap="round"/></svg>`;
}

function applyStatic(){
  document.documentElement.lang = settings.lang;
  document.documentElement.dir = settings.lang === 'ar' ? 'rtl' : 'ltr';
  document.querySelectorAll('[data-t]').forEach(el=>{ el.innerHTML = t(el.dataset.t) });
  $('#menuBtn').setAttribute('aria-label', t('menuAria'));
  $('#pthead').innerHTML = `<tr><th>${t('thFuel')}</th><th>${t('thYours')}</th><th>${t('thArea')}</th><th>${t('thMargin')}</th></tr>`;
  for (const k in keys) delete keys[k];
}
function renderHUD(){
  $('#money').textContent = eur(s.money);
  $('#rating').textContent = dec(s.rating,1);
  $('#dayLbl').textContent = t('day').includes('{n}') ? t('day',{n:s.day}) : t('day') + ' ' + s.day;
  const mins = 360 + Math.floor(s.t/DAY*960);
  $('#clock').textContent = String(Math.floor(mins/60)).padStart(2,'0') + ':' + String(mins%60).padStart(2,'0');
  $('#daybar').style.width = (s.t/DAY*100) + '%';
}
function renderSign(){
  const tier = s.upg.station;
  if ($('#app').dataset.tier !== String(tier)){ $('#app').dataset.tier = tier; $('#bgArt').innerHTML = bgArt(tier) }
  setHTML($('#ratingBox'),'rating', `<div class="rating-big"><b>${dec(s.rating,1)}</b><span class="stars">${starStr(s.rating)}</span></div>
    <div class="fame"><div class="fame-h"><b>${t('fameLbl')}</b><span>${Math.round(s.fame*100)} % · ${t('reviewsN',{n:s.reviewCount})}</span></div>
    <div class="bar"><i style="width:${s.fame*100}%;background:var(--led)"></i></div><p>${t('fameHint')}</p></div>
    <div class="reviews">${s.reviews.length ? s.reviews.map(r=>`<div class="review"><div class="rh"><span>${esc(rname(r))} · ${t('hDay')} ${r.d}</span><span class="stars">${starStr(r.sc)}</span></div><p>${esc(revText(r))}</p></div>`).join('') : `<p class="muted" style="margin:0">${t('noReviews')}</p>`}</div>`);
  const sn = $('#signName'), up = s.name.toUpperCase();
  if (sn.textContent !== up){ sn.textContent = up; sn.classList.toggle('long', up.length > 11) }
  setHTML($('#signRows'),'sign', FUELS.map(f=>{
    const [a,b] = priceParts(s.price[f.id]);
    return `<div class="srow"><div class="fname"><i style="background:${f.color}"></i>${fN(f.id).toUpperCase()}</div>
      <div class="led">${a}<sup>${b}</sup></div>
      <div class="adj"><button data-act="price" data-f="${f.id}" data-d="1" aria-label="+">+</button><button data-act="price" data-f="${f.id}" data-d="-1" aria-label="−">−</button></div></div>`;
  }).join(''));
  setHTML($('#ptable'),'ptable', FUELS.map(f=>{
    const [a,b] = priceParts(s.price[f.id]), [ma,mb] = priceParts(s.market[f.id]);
    const m = s.price[f.id] - fuelCost(f.id), [v,bg] = verdict(f.id);
    return `<tr><td>${fN(f.id)}<br><span class="verdict" style="background:${bg}">${v}</span></td><td>${a}${b}</td><td>${ma}${mb}</td><td class="${m>=0?'pos':'neg'}">${decL(m*cur().r,2)}</td></tr>`;
  }).join(''));
  const an = staffOf('analyst')[0];
  setHTML($('#anaBox'),'anaBox', an ? staffBox(an, s.autoPrice !== false ? t('anaOn') : t('anaOff'), 'autoprice', s.autoPrice !== false) : '');
  $('#newsWeek').textContent = t('newsWeek',{w:s.week.n});
  $('#trafficLvl').textContent = t('trafficLvl',{w:Math.ceil(s.day/7), p:Math.round(trafficStep()*100)});
  setHTML($('#newsList'),'newsList', s.week.news.map(id=>`<li>${newsT(id)[0]}</li>`).join(''));
  const td = s.today;
  setHTML($('#traffic'),'traffic', `<div><b class="pos">${td.cars}</b><span>${t('trFilled')}</span></div><div><b>${td.pricePass}</b><span>${t('trPrice')}</span></div><div><b>${td.fullPass}</b><span>${t('trFull')}</span></div>`);
}
function staffBox(p, text, act, on){
  const ini = esc(pname(p).split(' ').map(w=>w[0]).join('').slice(0,2));
  return `<div class="ana-box"><span class="ava" style="background:${p.color}">${ini}</span><div class="meta"><b>${esc(pname(p))} · ${t('r_'+p.role)}</b><span>${text}</span></div>
    <button class="btn alt" data-act="${act}">${on ? t('anaPause') : t('anaResume')}</button></div>`;
}
function renderPumps(){
  const n = pumpCount(); while (pumps.length < n) pumps.push(null);
  const html = pumps.map((c,i)=>{
    const pump = `<div class="pump"><div class="scr" id="scr${i}">--</div><div class="num">${i+1}</div><div class="hose"></div></div>`;
    if (!c) return `<button class="lane empty" id="lane${i}" data-act="pump" data-i="${i}">${pump}<div class="empty-msg">${t('laneFree')}</div></button>`;
    return `<button class="lane${c.leaving?' leaving':''}" id="lane${i}" data-act="pump" data-i="${i}">${pump}
      <div class="lane-body"><div class="lane-top"><span class="chip"><i style="background:${FUEL[c.fuel].color}"></i>${fN(c.fuel)}</span><span id="lt${i}"></span></div>
      ${c.type && c.type !== 'car' ? `<span class="sp-tag ${c.type}">${t('sp_'+c.type)}</span>` : ''}
      <div class="bar"><i id="fb${i}"></i></div><div class="bar thin"><i id="pb${i}"></i></div>${vehicleSVG(c)}</div></button>`;
  }).join('');
  setHTML($('#pumps'),'pumps', html);
  pumps.forEach((c,i)=>{
    if (!c) return;
    const r = c.pat/c.max;
    $('#lt'+i).textContent = `${Math.floor(c.filled)} / ${c.need} L`;
    $('#fb'+i).style.width = (c.filled/c.need*100) + '%';
    const pb = $('#pb'+i); pb.style.width = Math.max(0,r*100) + '%'; pb.style.background = patColor(r);
    $('#scr'+i).textContent = Math.floor(c.filled) + ' L';
    $('#lane'+i).classList.toggle('holding', !!hold && hold.i===i);
  });
  const mx = tankMax(s.upg.tank);
  setHTML($('#tanks'),'tanks', FUELS.map(f=>{
    const r = s.tank[f.id]/mx;
    return `<div class="tank">${fN(f.id)}<div class="bar"><i style="width:${r*100}%;background:${r<.15?'var(--bad)':f.color}"></i></div><span>${fmtL(s.tank[f.id])}</span></div>`;
  }).join(''));
  $('#pumpHint').textContent = s.upg.hold ? t('hintHold') : t('hintTap');
  const wc = $('#washCard'); wc.hidden = !s.upg.wash;
  if (s.upg.wash){
    const W = WASH[s.upg.wash];
    setHTML(wc,'wash', `<div class="title"><span>${t('u_wash'+s.upg.wash)}</span><small>${washQ.length ? t('washWaiting',{n:washQ.length}) : eur(W.price)}</small></div>
      <div class="wash-bay">${washCur ? vehicleSVG(washCur) + '<div class="bubbles"></div><div class="brush"></div>' : `<div class="empty-msg">${t('washFree')}</div>`}</div>
      <div class="bar"><i id="washBar"></i></div>`);
    const wb = $('#washBar'); if (wb) wb.style.width = washCur ? Math.min(100, washCur.prog/W.dur*100) + '%' : '0%';
  }
}
function renderShop(){
  $('#shopClosed').hidden = !!s.upg.shop; $('#shopOpen').style.display = s.upg.shop ? 'contents' : 'none';
  if (!s.upg.shop){
    setHTML($('#shopClosed'),'shopClosed', `<div class="closed-sign"><div class="door"></div><div class="board">${t('shopClosedLbl').toUpperCase()}</div></div>
      <h3>${t('shopClosedT')}</h3><p>${t('shopClosedP',{x:eur(BIG[0].costs[0])})}</p><button class="btn" data-act="go-upg">${t('shopClosedBtn')}</button>`);
    return;
  }
  const c = queue[0];
  let html;
  if (!c) html = `<div class="counter idle">${t('counterIdle')}</div>`;
  else {
    const st = custStatus(c);
    const label = !st.ready ? t('findMore',{n:st.pending.length}) : st.got.length ? t('charge',{x:eur(st.total)}) : t('saySorry');
    html = `<div class="counter"><div>${personSVG(c.skin,c.shirt)}</div><div class="bubble">
      <div class="wants">${c.items.map(x=>`<div class="want ${x.got?'got':(s.stock[x.p]||0)<=0?'out':''}" title="${pN(x.p)}">${PROD[x.p].icon}</div>`).join('')}</div>
      <div class="bar thin"><i id="cpb"></i></div>
      <div class="register"><button class="btn ${st.ready?'go':''}" data-act="charge" ${st.ready?'':'disabled'}>${label}</button></div></div></div>`;
  }
  setHTML($('#counter'),'counter', html);
  if (c){ const r = c.pat/c.max, pb = $('#cpb'); if (pb){ pb.style.width = Math.max(0,r*100)+'%'; pb.style.background = patColor(r) } }
  $('#queueLbl').textContent = queue.length > 1 ? t('moreWaiting',{n:queue.length-1}) : '';
  const want = c ? c.items.filter(x=>!x.got).map(x=>x.p) : [];
  setHTML($('#shelves'),'shelves', s.unlocked.map(id=>{
    const p = PROD[id], n = s.stock[id]||0;
    return `<button class="item ${n<=0?'none':''} ${want.includes(id)&&n>0?'want-it':''}" data-act="pick" data-p="${id}" aria-label="${pN(id)}, ${n}"><span class="st">${n}</span><span class="ic">${p.icon}</span><span class="nm">${pN(id)}</span><span class="pr">${eur(p.price)}</span></button>`;
  }).join(''));
}
function renderOffice(){
  const tabs = [['stock','tStock'],['deals','tDeals'],['upg','tUpg'],['staff','tStaff'],['report','tReport']];
  setHTML($('#tabs'),'tabs', tabs.map(([k,l])=>`<button role="tab" aria-selected="${k===officeTab}" data-act="otab" data-tab="${k}">${t(l)}${k==='deals'&&s.offers.length?` (${s.offers.length})`:''}</button>`).join(''));
  let h = '';
  const tag = id => disc(id) ? `<span class="tag">−${Math.round(disc(id)*100)}%</span>` : '';
  if (officeTab === 'stock'){
    const mg = staffOf('manager')[0];
    if (mg){ const on = s.autoStock !== false;
      h += `<div class="card" style="margin-bottom:14px">${staffBox(mg, on ? t('mgrOn',{p:SPEED.manager[mg.tier-1]}) + ' ' + t('mgrNote') : t('mgrOff'), 'autostock', on)}</div>` }
    const mx = tankMax(s.upg.tank);
    h += `<div class="card"><div class="title">${t('fuelDelivery')} <small>${t('tankCap',{x:fmtL(mx)})}</small></div><div class="list">` + FUELS.map(f=>{
      const c = fuelCost(f.id);
      return `<div class="row"><div class="meta"><b>${fN(f.id)}${tag(f.id)}</b><span>${t('perL',{c:curL(c)})}</span></div>
        <div class="acts"><button class="btn alt" data-act="fuel" data-f="${f.id}" ${s.money<500*c?'disabled':''}>+500 L · ${eur(500*c)}</button><button class="btn" data-act="fuelfull" data-f="${f.id}">${t('fill')}</button></div></div>`;
    }).join('') + `</div></div>`;
    if (!s.upg.shop) h += `<div class="card" style="margin-top:14px"><div class="title">${t('shopGoods')}</div><p class="muted" style="margin:0">${t('shopGoodsLocked')}</p></div>`;
    else h += `<div class="card" style="margin-top:14px"><div class="title">${t('shopGoods')} <small>${t('wholesale')}</small></div><div class="list">` + s.unlocked.map(id=>{
      const p = PROD[id], cost = p.box*prodCost(id);
      return `<div class="row"><span class="ico">${p.icon}</span><div class="meta"><b>${pN(id)}${tag(id)}</b><span>${t('onShelf',{n:s.stock[id]||0, p:eur(p.price)})}</span></div><div class="acts"><button class="btn" data-act="box" data-p="${id}" ${s.money<cost?'disabled':''}>${p.box}× · ${eur(cost)}</button></div></div>`;
    }).join('') + `</div></div>`;
  } else if (officeTab === 'deals'){
    if (s.active.length) h += `<div class="card"><div class="title">${t('runningDeals')}</div><div class="list">` + s.active.map(a=>`<div class="row"><div class="meta"><b>${dealText(DEAL[a.id])}</b><span>${DEAL[a.id].who}</span></div><span class="chip">${t('daysLeft',{n:a.days})}</span></div>`).join('') + `</div></div>`;
    h += `<div class="title" style="margin-top:${s.active.length?14:0}px">${t('offersToday')} <small>${t('newEveryMorning')}</small></div><div style="display:flex;flex-direction:column;gap:10px;margin-top:8px">`;
    h += s.offers.length ? s.offers.map(id=>{ const d = DEAL[id];
      return `<div class="deal"><div class="who">${d.who.toUpperCase()}</div><div class="what">${dealText(d)}</div><div class="foot"><span>${d.kind==='unlock'?t('permanent'):t('forDays',{n:d.days})}</span><button class="btn" data-act="deal" data-id="${id}" ${s.money<d.fee?'disabled':''}>${t('signDeal')} · ${eur(d.fee)}</button></div></div>` }).join('')
      : `<p class="muted" style="margin:0">${t('noOffers')}</p>`;
    h += `</div>`;
  } else if (officeTab === 'staff'){
    const wages = s.staff.reduce((a,x)=>a+x.wage,0);
    const eff = p => { const v = SPEED[p.role][p.tier-1]; return t('e_'+p.role,{n:p.role==='attendant' ? dec(v,1) : v, p:v}) };
    const pips = n => `<span class="pips">${[1,2,3].map(k=>`<i class="${k<=n?'on':''}"></i>`).join('')}</span>`;
    const ini = p => esc(pname(p).split(' ').map(w=>w[0]).join('').slice(0,2));
    const who = p => `<span class="ava" style="background:${p.color}">${ini(p)}</span><div class="meta"><b>${esc(pname(p))}${pips(p.tier)}</b><span>${t('r_'+p.role)} · ${t('lvl'+p.tier)}</span><span>${eff(p)}</span>`;
    h += `<div class="card"><div class="title">${t('staffTitle')} <small>${t('staffCount',{n:s.staff.length, w:eur(wages)})}</small></div>
      <div class="slots">${ROLES.map(r=>`<span class="chip">${t('r_'+r)} ${staffOf(r).length}/${STAFF_MAX[r]}</span>`).join('')}</div><div class="list">`;
    h += s.staff.length ? s.staff.map(p=>{ const d = s.day - p.since;
      return `<div class="row">${who(p)}<span>${t('wageDay',{w:eur(p.wage)})} · ${d ? t('sinceDays',{n:d}) : t('newHire')}</span></div>
        <div class="acts"><button class="btn ${fireArm===p.id?'danger':'alt'}" data-act="fire" data-id="${p.id}">${fireArm===p.id ? t('fireSure',{x:eur(p.wage)}) : t('fire')}</button></div></div>` }).join('')
      : `<p class="muted" style="margin:0">${t('staffEmpty')}</p>`;
    h += `</div><p class="muted" style="margin:8px 0 0;font-size:13px">${t('wagesNote')}</p></div>`;
    h += `<div class="card" style="margin-top:14px"><div class="title">${t('applicants')} <small>${t('applicantsHint')}</small></div><div class="list">`;
    h += s.applicants.length ? s.applicants.map(p=>{ const full = staffOf(p.role).length >= STAFF_MAX[p.role], fee = hireFee(p);
      return `<div class="row">${who(p)}<span>${t('wageDay',{w:eur(p.wage)})}</span></div>
        <div class="acts"><button class="btn" data-act="hire" data-id="${p.id}" ${full||s.money<fee?'disabled':''}>${full ? t('full') : t('hire',{x:eur(fee)})}</button></div></div>` }).join('')
      : `<p class="muted" style="margin:0">${t('noApplicants')}</p>`;
    h += `</div></div>`;
  } else if (officeTab === 'upg'){
    h += `<div class="card"><div class="title">${t('bigTitle')} <small>${t('bigHint')}</small></div><div style="display:flex;flex-direction:column;gap:10px">` + BIG.map(u=>{
      const l = s.upg[u.id], max = l >= u.costs.length, cost = u.costs[l], st = u.id === 'station';
      const nm = k => st ? t('st_'+STATIONS[k].id) : k ? t('u_'+u.id+k) : t(u.id === 'shop' ? 'shopClosedLbl' : 'washNone');
      const desc = max ? '' : st ? t('stDesc',{tr:Math.round((STATIONS[l+1].traffic-1)*100), r:eur(STATIONS[l+1].rent)})
        : u.id === 'wash' ? t('washDesc',{p:eur(WASH[l+1].price), d:WASH[l+1].dur})
        : u.id === 'shop' ? t('shopDesc') : t('wcDesc'+(l+1),{p:eur(WC[l+1].fee), s:eur(WC[2].shower)});
      return `<div class="big"><h4>${t('big_'+u.id)}</h4><p>${t('now')}: <b>${nm(l)}</b>${max ? '' : ` → <b>${nm(l+1)}</b>`}</p>${desc ? `<p>${desc}</p>` : ''}
        <div class="foot">${max ? `<span class="chip">${t('max')}</span>` : `<button class="btn ${bigArm===u.id?'danger':''}" data-act="big" data-id="${u.id}" ${s.money<cost?'disabled':''}>${bigArm===u.id ? t('bigSure',{x:eur(cost)}) : eur(cost)}</button>`}</div></div>`;
    }).join('') + `</div></div>`;
    h += `<div class="card" style="margin-top:14px"><div class="title">${t('upgTitle')}</div><div class="list">` + UPG.map(u=>{
      const l = s.upg[u.id], max = l >= u.costs.length;
      return `<div class="row"><div class="meta"><b>${t('u_'+u.id)}<span class="pips">${u.costs.map((_,k)=>`<i class="${k<l?'on':''}"></i>`).join('')}</span></b><span>${t('now')}: ${u.eff(l)}${max?'':` → ${u.eff(l+1)}`}</span></div>
        <div class="acts">${max?`<span class="chip">${t('max')}</span>`:`<button class="btn" data-act="upg" data-id="${u.id}" ${s.money<u.costs[l]?'disabled':''}>${eur(u.costs[l])}</button>`}</div></div>`;
    }).join('') + `</div></div>`;
  } else {
    const td = s.today, rev = td.fuel + td.shop + (td.wash||0) + (td.tips||0) + (td.wc||0) + (td.sh||0), bl = bills(), loanDue = s.loan ? (s.loan.type==='month' ? s.loan.daily : s.loan.repay) : 0, bt = billTotal() + loanDue, net = rev - td.spent - bt;
    const dTax = (TAX_EVERY - s.day % TAX_EVERY) % TAX_EVERY, taxEst = Math.max(0, s.taxBase + net)*TAX_RATE;
    h += `<div class="card"><div class="title">${t('todayDay',{n:s.day})}</div><div class="stats">
      <div class="stat"><span>${t('stFuel')}</span><b>${eur(td.fuel)}</b></div><div class="stat"><span>${t('stShop')}</span><b>${eur(td.shop)}</b></div>
      <div class="stat"><span>${t('stSpent')}</span><b>${eur(td.spent)}</b></div><div class="stat"><span>${t('stBills')}</span><b>${eur(bt)}</b></div>
      <div class="stat"><span>${t('stProfit')}</span><b class="${net>=0?'pos':'neg'}">${eur(net)}</b></div><div class="stat"><span>${t('stCars')}</span><b>${td.cars} · ${td.lost}</b></div></div></div>`;
    h += `<div class="card" style="margin-top:14px"><div class="title">${t('running')} <small>${t('paidClosing')}</small></div><div class="list">${bl.map(([n,a])=>`<div class="row"><div class="meta"><b>${t(n)}</b></div><b>${eur(a)}</b></div>`).join('')}
      ${s.loan ? (s.loan.type==='month'
        ? `<div class="row"><div class="meta"><b>${t('loanRate',{i:s.loan.paid+1, n:s.loan.n})}</b><span>${t('loanTitle')} · ${eur(s.loan.amount)}</span></div><b>${eur(s.loan.daily)}</b></div>`
        : `<div class="row"><div class="meta"><b>${t('dayRepay')}</b><span>${t('dayTitle')} · ${eur(s.loan.amount)}</span></div><b>${eur(s.loan.repay)}</b></div>`) : ''}
      <div class="row"><div class="meta"><b>${t('taxLine',{p:Math.round(TAX_RATE*100)})}</b><span>${dTax?t('taxDueIn',{n:dTax, d:s.day+dTax}):t('taxTonight')} · ${t('everyN',{n:TAX_EVERY})}</span></div><b>≈ ${eur(taxEst)}</b></div></div></div>`;
    if (s.receipt) h += `<button class="btn alt" data-act="rc-open" style="margin-top:14px;width:100%">${t('rcLast')}</button>`;
    h += `<div class="card" style="margin-top:14px"><div class="title">${t('lastDays')}</div>` + (s.history.length ? `<div style="overflow-x:auto"><table class="hist"><thead><tr><th>${t('hDay')}</th><th>${t('hSales')}</th><th>${t('hGoods')}</th><th>${t('hBills')}</th><th>${t('hProfit')}</th></tr></thead><tbody>${s.history.map(d=>{
        const sales = d.sales ?? ((d.fuel||0)+(d.shop||0)), b = (d.bills||0)+(d.tax||0), p = d.profit ?? (sales-(d.spent||0));
        return `<tr><td>${d.day}${d.tax?` <span class="tag">${t('taxTag')}</span>`:''}</td><td>${eur(sales)}</td><td>${eur(d.spent||0)}</td><td>${eur(b)}</td><td class="${p>=0?'pos':'neg'}">${eur(p)}</td></tr>`}).join('')}</tbody></table></div>` : `<p class="muted" style="margin:0">${t('firstDay')}</p>`) + `</div>`;
    h += `<div class="card" style="margin-top:14px"><div class="title">${t('howTitle')}</div><ul class="how">${t('how').map(x=>`<li>${x}</li>`).join('')}</ul></div>`;
  }
  setHTML($('#office'),'office', h);
}
const NAV = [
  ['navSign','<path d="M7 3h10v12H7z M9 15v6 M15 15v6 M9.5 7h5 M9.5 10.5h5"/>'],
  ['navPumps','<path d="M5 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16 M3 21h14 M8 7h4 M15 9l3 2v6a1.5 1.5 0 0 0 3 0V8l-3-3"/>'],
  ['navShop','<path d="M4 4h2l2.4 11h9.2L20 7H7 M9 20a1 1 0 1 0 0-.01 M17 20a1 1 0 1 0 0-.01"/>'],
  ['navOffice','<path d="M8 4h8v3H8z M6 5H5v16h14V5h-1 M8 11h8 M8 15h5"/>'],
];
function renderNav(){
  const badge = [0, pumps.filter(c=>c&&!c.leaving).length, s.upg.shop ? queue.length : 0, 0];
  setHTML($('#nav'),'nav', NAV.map(([l,p],i)=>`<button data-act="go" data-i="${i}" aria-current="${i===screenIdx}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${p}</svg>${t(l)}${i===2 && !s.upg.shop ? ' 🔒' : ''}${badge[i]?`<span class="badge">${badge[i]}</span>`:''}</button>`).join(''));
}
function render(){ renderHUD(); renderSign(); renderPumps(); renderShop(); renderOffice(); renderNav() }

/* ================= MENU ================= */
function renderLogo(){
  const nm = $('#logoName'), led = $('#logoLed');
  if (hasSave){
    nm.textContent = s.name.toUpperCase();
    led.innerHTML = `<small>${t('wkShort')}</small>${Math.ceil(s.day/7)} <small>${t('dayShort')}</small>${s.day}`;
    led.setAttribute('aria-label', t('paperWeek',{w:Math.ceil(s.day/7), d:s.day}));
  } else {
    nm.textContent = fN('e10').toUpperCase();
    led.textContent = decL(0.09,2); led.removeAttribute('aria-label');
  }
}
const PRIVACY = {"en": ["Privacy", "Lacumexple does not collect, store or share any personal data.", ["No accounts, no ads, no analytics, no tracking, no cookies.", "The app never connects to the internet. All fonts and sounds are built in.", "Your save game and settings stay only on this device and are deleted when you uninstall the app."], "Questions: please contact the developer via the e-mail address shown on the Google Play store listing.", "Last updated"], "de": ["Datenschutz", "Lacumexple erhebt, speichert und teilt keine personenbezogenen Daten.", ["Keine Konten, keine Werbung, keine Analyse, kein Tracking, keine Cookies.", "Die App verbindet sich nie mit dem Internet. Alle Schriften und Sounds sind eingebaut.", "Spielstand und Einstellungen bleiben nur auf diesem Gerät und werden beim Deinstallieren gelöscht."], "Fragen: bitte über die im Google-Play-Eintrag angegebene E-Mail-Adresse.", "Zuletzt aktualisiert"], "tr": ["Gizlilik", "Lacumexple hiçbir kişisel veri toplamaz, saklamaz veya paylaşmaz.", ["Hesap, reklam, analiz, takip ve çerez yok.", "Uygulama internete hiç bağlanmaz. Tüm yazı tipleri ve sesler içinde gömülüdür.", "Oyun kaydın ve ayarların yalnızca bu cihazda kalır, uygulamayı kaldırınca silinir."], "Sorular için Google Play sayfasındaki e-posta adresini kullanabilirsin.", "Son güncelleme"], "ru": ["Конфиденциальность", "Lacumexple не собирает, не хранит и не передаёт персональные данные.", ["Нет аккаунтов, рекламы, аналитики, отслеживания и cookies.", "Приложение никогда не подключается к интернету. Все шрифты и звуки встроены.", "Сохранения и настройки хранятся только на этом устройстве и удаляются вместе с приложением."], "Вопросы: пишите разработчику на адрес электронной почты, указанный на странице приложения в Google Play.", "Обновлено"], "es": ["Privacidad", "Lacumexple no recopila, almacena ni comparte datos personales.", ["Sin cuentas, sin anuncios, sin analíticas, sin rastreo, sin cookies.", "La app nunca se conecta a internet. Todas las fuentes y sonidos están incluidos.", "Tu partida y tus ajustes se guardan solo en este dispositivo y se borran al desinstalar la app."], "Preguntas: contacta con el desarrollador a través del correo indicado en la ficha de Google Play.", "Última actualización"], "fr": ["Confidentialité", "Lacumexple ne collecte, ne stocke et ne partage aucune donnée personnelle.", ["Pas de compte, pas de pub, pas d’analyse, pas de suivi, pas de cookies.", "L’app ne se connecte jamais à internet. Toutes les polices et tous les sons sont intégrés.", "Ta partie et tes réglages restent uniquement sur cet appareil et sont supprimés avec l’app."], "Questions : contacte le développeur via l’adresse e-mail indiquée sur la fiche Google Play.", "Dernière mise à jour"], "zh": ["隐私", "Lacumexple 不收集、不存储、也不分享任何个人数据。", ["没有账号、广告、统计分析、跟踪或 Cookie。", "应用从不连接互联网，所有字体和音效都已内置。", "你的存档和设置只保存在本设备上，卸载应用时会被删除。"], "如有疑问，请通过 Google Play 商店页面上显示的电子邮件地址联系开发者。", "最后更新"], "ja": ["プライバシー", "Lacumexple は個人データを収集・保存・共有しません。", ["アカウント、広告、解析、トラッキング、Cookie はありません。", "アプリはインターネットに一切接続しません。フォントとサウンドはすべて内蔵です。", "セーブデータと設定はこの端末にのみ保存され、アンインストール時に削除されます。"], "ご質問は、Google Play のストアページに記載されたメールアドレスから開発者にお問い合わせください。", "最終更新"], "ko": ["개인정보", "Lacumexple은 개인 데이터를 수집, 저장, 공유하지 않습니다.", ["계정, 광고, 분석, 추적, 쿠키가 없습니다.", "앱은 인터넷에 전혀 연결하지 않습니다. 모든 글꼴과 사운드가 내장되어 있어요.", "저장 데이터와 설정은 이 기기에만 남고, 앱을 삭제하면 함께 지워집니다."], "문의 사항은 Google Play 스토어 페이지에 표시된 이메일 주소로 개발자에게 연락해 주세요.", "최종 업데이트"], "pl": ["Prywatność", "Lacumexple nie zbiera, nie przechowuje ani nie udostępnia żadnych danych osobowych.", ["Bez kont, reklam, analityki, śledzenia i plików cookie.", "Aplikacja nigdy nie łączy się z internetem. Wszystkie czcionki i dźwięki są wbudowane.", "Zapis gry i ustawienia zostają tylko na tym urządzeniu i znikają po odinstalowaniu."], "Pytania: skontaktuj się z twórcą przez adres e-mail podany na stronie aplikacji w Google Play.", "Ostatnia aktualizacja"], "nl": ["Privacy", "Lacumexple verzamelt, bewaart en deelt geen persoonsgegevens.", ["Geen accounts, geen reclame, geen analyse, geen tracking, geen cookies.", "De app maakt nooit verbinding met internet. Alle lettertypen en geluiden zitten erin.", "Je spel en instellingen blijven alleen op dit apparaat en worden verwijderd als je de app verwijdert."], "Vragen: neem contact op met de ontwikkelaar via het e-mailadres op de Google Play-pagina.", "Laatst bijgewerkt"], "ar": ["الخصوصية", "لا تجمع Lacumexple أي بيانات شخصية ولا تحفظها ولا تشاركها.", ["لا حسابات، لا إعلانات، لا تحليلات، لا تتبّع، لا ملفات تعريف ارتباط.", "التطبيق لا يتصل بالإنترنت أبدًا. جميع الخطوط والأصوات مدمجة فيه.", "حفظ اللعبة والإعدادات يبقيان على هذا الجهاز فقط ويُحذفان عند إزالة التطبيق."], "للاستفسارات: تواصل مع المطوّر عبر البريد الإلكتروني الظاهر في صفحة التطبيق على Google Play.", "آخر تحديث"]};
const PRIVACY_DATE = '15.11.2026';
function privacyHTML(){
  const pv = PRIVACY[settings.lang] || PRIVACY.en;
  return `<p class="priv-lead">${pv[1]}</p><ul class="priv-list">${pv[2].map(x=>`<li>${x}</li>`).join('')}</ul>
    <p class="priv-note">${pv[3]}</p><p class="priv-dev">Lacumexple · Enes Fatih Karabag · ${pv[4]}: ${PRIVACY_DATE}</p>`;
}
function renderMenu(){
  renderLogo();
  let h = '';
  if (menuView === 'main'){
    h = `<button class="btn go mbtn" data-act="m-continue" ${hasSave?'':'disabled'}>${t('cont')}${hasSave?`<span class="station-chip">${esc(s.name)}</span>`:''}<small>${hasSave?t('contSub',{d:s.day, m:eur(s.money)}):t('noSave')}</small></button>
      <button class="btn mbtn" data-act="m-new">${t('newGame')}</button>
      ${hasSave?`<button class="btn alt mbtn" data-act="m-view" data-v="rename">${t('rename')}</button>`:''}
      <button class="btn alt mbtn" data-act="m-view" data-v="options">${t('options')}</button>
      <button class="btn alt mbtn" data-act="tut-open">${t('tutMenu')}</button>
      <button class="btn alt mbtn" data-act="m-view" data-v="credits">${t('credits')}</button>
      <button class="btn alt mbtn" data-act="m-view" data-v="privacy">${(PRIVACY[settings.lang]||PRIVACY.en)[0]}</button>`;
  } else if (menuView === 'confirm'){
    h = `<h2>${t('overwriteTitle')}</h2><p style="margin:0">${t('overwriteText',{d:s.day})}</p>
      <button class="btn danger mbtn" data-act="m-newgo">${t('eraseStart')}</button>
      <button class="btn alt mbtn" data-act="m-view" data-v="main">${t('back')}</button>`;
  } else if (menuView === 'name' || menuView === 'rename'){
    const isNew = menuView === 'name', val = isNew ? '' : s.name;
    h = `<form id="nameForm" data-mode="${menuView}" style="display:flex;flex-direction:column;gap:10px" novalidate>
      <h2>${t(isNew?'nameTitle':'renameTitle')}</h2>
      <div class="name-preview" id="namePreview">${esc((val||'Lacumexple').toUpperCase())}</div>
      <div class="opt"><label for="stationName">${t('nameLabel')}</label>
      <input class="name-input" id="stationName" maxlength="${NAME_MAX}" autocomplete="off" placeholder="${esc(t('namePh'))}" value="${esc(val)}"></div>
      <p class="err" id="nameErr" hidden>${t('nameEmpty')}</p>
      <button class="btn go mbtn" type="submit">${t(isNew?'nameNext':'saveName')}</button>
      <button class="btn alt mbtn" type="button" data-act="m-view" data-v="main">${t('back')}</button></form>`;
  } else if (menuView === 'options'){
    h = `<h2>${t('options')}</h2>
      <div class="opt"><span class="lbl">${t('language')}</span><div class="seg seg3">${LANGS.map(([k,n])=>`<button data-act="m-lang" data-l="${k}" aria-pressed="${settings.lang===k}">${n}</button>`).join('')}</div></div>
      <div class="opt"><span class="lbl">${t('currency')}</span><div class="seg">${Object.entries(CURS).map(([k,c])=>`<button data-act="m-cur" data-c="${k}" aria-pressed="${curCode()===k}" aria-label="${k}">${c.sym}</button>`).join('')}</div><small class="muted">${t('curNote')}</small></div>
      <div class="opt"><span class="lbl">${t('sound')}</span><div class="seg"><button data-act="m-sound" data-on="1" aria-pressed="${settings.sound}">${t('on')}</button><button data-act="m-sound" data-on="0" aria-pressed="${!settings.sound}">${t('off')}</button></div></div>
      <div class="opt"><label for="vol">${t('volume')}</label><input id="vol" type="range" min="0" max="1" step="0.05" value="${settings.volume}" ${settings.sound?'':'disabled'}></div>
      <button class="btn alt mbtn" data-act="m-view" data-v="main">${t('back')}</button>`;
  } else if (menuView === 'privacy'){
    h = `<h2>${(PRIVACY[settings.lang]||PRIVACY.en)[0]}</h2>${privacyHTML()}
      <button class="btn alt mbtn" data-act="m-view" data-v="main">${t('back')}</button>`;
  } else if (menuView === 'credits'){
    h = `<h2>${t('credits')}</h2><dl class="credits">
      <div><dt>${t('crIdea')}</dt><dd>Enes Fatih Karabag</dd></div>
      <div><dt>${t('crCode')}</dt><dd>Enes Fatih Karabag</dd></div>
      <div><dt>${({en:'Fonts',de:'Schriftarten',tr:'Yazı tipleri',ru:'Шрифты',es:'Tipografías',fr:'Polices',zh:'字体',ja:'フォント',ko:'글꼴',pl:'Czcionki',nl:'Lettertypen',ar:'الخطوط'})[settings.lang]||'Fonts'}</dt><dd class="fonts-cr">Bungee – David Jonathan Ross<br>Baloo 2 · Baloo Bhaijaan 2 – Ek Type<br>VT323 – Peter Hull<br>PT Serif – ParaType<br>UnifrakturMaguntia – j. ‘mach’ wust<br>Courier Prime – Alan Dague-Greene<small>SIL Open Font License 1.1</small></dd></div>
      <div><dt>${t('crSounds')}</dt><dd>${t('crSoundsTxt')}</dd></div></dl>
      <p style="margin:0;font-weight:800">${t('crThanks')}</p>
      <button class="btn alt mbtn" data-act="m-view" data-v="main">${t('back')}</button>`;
  }
  $('#mpanel').innerHTML = h;
  const inp = $('#stationName');
  if (inp && !matchMedia('(pointer:coarse)').matches) inp.focus();
}
document.addEventListener('submit', e=>{
  if (e.target.id !== 'nameForm') return;
  e.preventDefault();
  const name = $('#stationName').value.replace(/\s+/g,' ').trim().slice(0, NAME_MAX);
  if (!name){ $('#nameErr').hidden = false; SFX.bad(); return }
  SFX.cash();
  if (e.target.dataset.mode === 'name'){ startNew(name) }
  else { s.name = name; save(); toast(t('renamed')); menuView = 'main'; renderMenu(); render() }
});
/* ---------- story ---------- */
const STORY_T = {
de:{you:'Du',
 c_vlog:'{vlog}',r_vlog:'Vlogger',c_fire:'{fire}',r_fire:'Feuerwehr',c_groom:'{groom}',r_groom:'Bräutigam',c_bride:'{bride}',r_bride:'Braut',rcSafety:'Brandschutz',rcRepair:'Reparatur',
 vl0:'Ein knallbuntes Wohnmobil mit einer Kamera auf dem Dach hält an. Ein junger Typ hält sein Handy am Selfie-Stick in die Luft.',
 vl1:'Was geht, Leute! Hier ist {vlog} von {chan}! Heute teste ich die Tankstellen der Gegend. Darf ich bei dir filmen?',
 vl2a:'Klar, film los!',vl2b:'Bitte keine Kameras hier.',vl3a:'Mega! Dann zeig mal, wie schnell du tanken kannst!',vl3b:'Okay, schade. Peace!',
 vl4:'{vlog} ist zurück und hält dir grinsend das Handy hin.',vl5:'Schau mal! Mein Video über {name} hat schon 200.000 Aufrufe. Heute wollen alle hier tanken!',
 vl6:'Diesmal bringt {vlog} einen Karton voller T-Shirts mit.',vl7:'Merch-Zeit! Auf den Shirts ist dein Logo. Wollen wir sie zusammen verkaufen? Die Hälfte gehört dir.',
 vl8a:'Klar, wir teilen!',vl8b:'Ich möchte lieber nichts verkaufen.',vl9a:'Deal! Die ersten sind schon weg. Hier, {x} für dich.',vl9b:'Kein Ding, dann verschenke ich sie an meine Fans.',
 fi0:'Ein Feuerwehrauto mit Leiter auf dem Dach biegt auf den Hof. Ein Mann mit rotem Helm steigt aus.',
 fi1:'{fire}, Freiwillige Feuerwehr. Wir kontrollieren diese Woche die Sicherheit an allen Tankstellen.',
 fi2:'Bei dir fehlen Feuerlöscher an den Säulen. Für {x} rüsten wir dich komplett aus. Machst du mit?',
 fi3a:'Ja, Sicherheit geht vor.',fi3b:'Das ist mir zu teuer.',fi4a:'Sehr vernünftig. Ab jetzt tanken wir auch immer bei dir.',fi4b:'Wie du meinst. Hoffen wir, dass nichts passiert.',
 fi5:'Der ganze Löschzug kommt zum Tanken. Die Feuerwehrleute kaufen Kaffee für die ganze Wache.',fi6:'Danke! Ohne eine Tankstelle in der Nähe wären wir aufgeschmissen.',
 fi7:'Plötzlich qualmt es unter der Motorhaube eines Autos an Säule 2! Der Fahrer springt panisch heraus.',
 fi8a:'Du greifst sofort zum neuen Feuerlöscher. Ein Zischen, und das Feuer ist aus.',fi9a:'Ich habe es über Funk gehört. Super reagiert! Genau dafür waren die Löscher da.',
 fi8b:'Kein Feuerlöscher in Reichweite! Du rufst die Feuerwehr, und bis sie da ist, wird die Säule beschädigt.',fi9b:'Das hätte schlimmer ausgehen können. Die Reparatur kostet dich {x}. Denk an die Feuerlöscher!',
 wd0:'Hupend fährt ein weißes Hochzeitsauto mit Schleifen auf den Hof, dahinter ein langer Konvoi.',
 wd1:'Hallo! Ich bin {groom}, und das ist {bride}. Wir heiraten heute, und alle Autos brauchen noch Sprit!',wd2:'Kannst du uns helfen? Die Feier fängt in einer Stunde an!',
 wd3a:'Herzlichen Glückwunsch! Ich tanke alle, so schnell ich kann.',wd3b:'Tut mir leid, heute ist zu viel los.',
 wd4a:'Danke! Wer schnell tankt, gibt Trinkgeld, und für dich gibt es Hochzeitstorte.',wd4b:'Oh nein ... dann fahren wir eben zur Konkurrenz.',
 wd5:'Im Briefkasten liegt eine Karte mit einem Foto: das Hochzeitspaar vor deiner Tankstelle.',wd6:'Danke, dass du unseren großen Tag gerettet hast! Das Foto ist sogar in der Zeitung erschienen.',
 wd7:'{groom} und {bride} kommen mit der ganzen Familie vorbei.',wd8:'Meine Schwester heiratet nächsten Monat. Wir haben allen erzählt: Getankt wird nur bei {name}!',
 c_mia:'{mia}',r_mia:'Food-Truck',c_rally:'{rally}',r_rally:'Teamchef',c_taxi:'{taxi}',r_taxi:'Taxi-Unternehmer',rcRent:'Standgebühr Food-Truck',
 fd0:'Ein bunter Food-Truck rollt auf den Hof und hält am Rand. Eine junge Frau mit Kochmütze springt heraus.',
 fd1:'Hallo! Ich bin {mia} und verkaufe die beste {dish} der Gegend. Darf ich meinen Truck hier auf deinem Hof parken?',
 fd2:'Ich zahle dir jeden Tag {x} Standgebühr. Und meine Kunden tanken dann bestimmt auch bei dir!',
 fd3a:'Klar, stell dich hin!',fd3b:'Lieber nicht, sorry.',fd4a:'Super! Morgen geht’s los. Du wirst den Duft lieben.',fd4b:'Schade. Vielleicht ein andermal!',
 fd5:'Plötzlich wird es im Food-Truck dunkel. {mia} kommt mit einem Verlängerungskabel angerannt.',
 fd6:'Mein Generator ist kaputt! Darf ich mich an deinen Strom hängen? Sonst wird die ganze {dish} kalt.',
 fd7a:'Natürlich, steck ein. Geht aufs Haus.',fd7b:'Klar, aber der Strom kostet extra.',fd8a:'Du bist ein Engel! Das erzähle ich allen meinen Kunden.',fd8b:'Verstehe ... hier, {x} für den Strom.',
 fd9:'Am Abend hängen Lichterketten über dem Hof. {mia} hat zum Straßenfest eingeladen, und die halbe Stadt ist da.',
 fd10:'Schau dir das an! Alle wollen {dish}, und danach tanken sie bei dir. Heute wird ein Rekordtag!',fd11:'So viel los war hier seit vierzig Jahren nicht mehr!',
 ry0:'Ein Rallyeauto mit der Startnummer 27 donnert auf den Hof. Dahinter hält ein Transporter voller Reifen.',
 ry1:'Hi! {rally}, Teamchef von {team}. Nächste Woche fährt die Rallye direkt an deiner Tankstelle vorbei.',
 ry2:'Wir suchen einen Service-Stopp für unsere Autos. Sie brauchen viel Super Plus und zahlen gut, wenn es schnell geht. Bist du dabei?',
 ry3a:'Klar, ich bin dabei!',ry3b:'Das ist mir zu laut.',ry4a:'Perfekt! Ab jetzt kommen unsere Trainingsautos öfter vorbei.',ry4b:'Schade, dann fahren wir eben weiter.',
 ry5:'Heute ist Rallye-Tag! Zuschauer stehen an der Straße, und ein Rallyeauto nach dem anderen biegt zum Tanken ein.',
 ry6:'Jetzt zählt jede Sekunde! Wer schnell tankt, bekommt ordentlich Trinkgeld.',
 ry7:'{rally} kommt mit einem riesigen Pokal auf den Hof.',ry8:'Wir haben gewonnen! Und ab jetzt klebt das Logo von {name} auf unserem Auto.',
 ry9:'Hier, {x} Siegprämie für den besten Service-Stopp der ganzen Rallye!',
 tx0:'Ein gelbes Taxi hält an Säule 1. Ein Mann mit Schiebermütze steigt aus und mustert die Preistafel.',
 tx1:'{taxi}, mir gehört das Taxi-Unternehmen in der Stadt. Zwölf Wagen, die jeden Tag tanken müssen.',
 tx2:'Wenn du uns 5 % Rabatt gibst, tanken alle meine Fahrer nur noch bei dir. Abgemacht?',
 tx3a:'Abgemacht!',tx3b:'Rabatte gibt es bei mir nicht.',tx4a:'Handschlag! Meine Fahrer kommen ab morgen.',tx4b:'Dann eben nicht. Die Konkurrenz freut sich.',
 tx5:'{taxi} kommt mit einem Rucksack zu dir. Ein Fahrgast hat ihn im Taxi vergessen.',
 tx6:'Darin sind ein Laptop und ein Umschlag mit Geld. Kannst du ihn aufbewahren, bis sich jemand meldet?',
 tx7a:'Natürlich. Ich rufe gleich die Polizei an, damit die Besitzerin ihn zurückbekommt.',tx7b:'Leg ihn einfach hinter die Kasse.',
 tx8a:'Eine Stunde später holt eine erleichterte Studentin ihren Rucksack ab und lässt {x} Finderlohn da.',tx8b:'Am Abend holt die Besitzerin ihn ab und bedankt sich freundlich.',
 tx9:'{taxi} kommt mit einer Torte zu dir. Darauf steht in Zuckerguss: „Danke!“',
 tx10:'Meine Fahrer lieben deine Tankstelle. Wir haben drei neue Wagen gekauft, und alle tanken hier!',narr:'',next:'Weiter',
 c_helga:'{helgaT}',r_helga:'Hofladen nebenan',c_klaus:'{klausT}',r_klaus:'Hof hinterm Hügel',c_deniz:'{deniz}',r_deniz:'Werkstatt gegenüber',
 c_becker:'{beckerT}',r_becker:'Polizei',c_vito:'Vito',r_vito:'Unbekannter',c_sal:'Sal',r_sal:'Unbekannter',
 n0:'Kaum hast du die Tür aufgeschlossen, kommen schon die ersten Nachbarn vorbei.',
 n1:'Hallo, junger Mensch! Ich bin {helga}, mir gehört der Hofladen gleich nebenan. Schön, dass {name} wieder offen hat!',
 n2:'Ein Tipp von mir: Mach bald deinen kleinen Shop auf. Morgens wollen die Leute ihren Kaffee, und lass die Regale dann nie leer werden.',
 n3:'Moin! {klaus}, mein Hof liegt hinterm Hügel. Mein Traktor wird hier bestimmt oft tanken.',
 n4:'Lies jede Woche die Zeitung. Brennt eine Raffinerie oder geht die Ernte los, wird Diesel teuer. Dann kannst du deine Preise anheben.',
 n5:'Hey, ich bin {deniz}, mir gehört die Werkstatt gegenüber. Hier spricht sich alles schnell herum.',
 n6:'Bediene die Leute schnell und bleib fair bei den Preisen. Gute Bewertungen bringen dir jeden Tag mehr Kunden. Und wenn es zu viel wird, stell einen Tankwart ein.',
 n7:'Danke euch, das hilft mir sehr! Kommt gern mal auf einen Kaffee vorbei.',
 n8:'Machen wir. Viel Glück, Kind!',
 nh0:'Eine ältere Dame mit einem Korb voller Äpfel kommt aus dem Hofladen nebenan herüber.',
 nthx:'Danke, {helga}! Das merke ich mir.',
 nk0:'Ein Traktor tuckert auf den Hof. Ein Bauer mit Strohhut steigt aus und tippt sich zur Begrüßung an den Hut.',
 nthx2:'Danke für den Tipp, {klaus}!',
 nd0:'Ein junger Mann im Arbeitsoverall kommt von der Werkstatt gegenüber herüber und wischt sich die Hände an einem Lappen ab.',
 h0:'Der schwarze Wagen ist schon wieder da. Vito und Sal tanken voll, ohne zu fragen.',
 h1:'Da sind wir wieder. Freunde besuchen sich eben.',
 h2:'Schreiben Sie es einfach an, ja? Ach nein, wir zahlen ja nicht.',
 h3a:'Das geht so nicht weiter!',h3b:'(Nichts sagen)',
 h4a:'Ganz ruhig. Bald reden wir über ein richtiges Geschäft.',
 h4b:'Braver Junge.',
 p0:'Ein Streifenwagen fährt an Säule 1. Ein Polizist steigt aus und kommt lächelnd auf dich zu.',
 p1:'Guten Tag! {beckerT}. Ich wollte mich mal vorstellen, ich fahre hier jeden Tag Streife.',
 p2:'Herzlich willkommen in unserem Städtchen! Läuft das Geschäft gut an?',
 p3:'Gibt es hier irgendwelche Probleme? Seltsame Kunden, Ärger an der Kasse?',
 p3a:'Nein, bisher ist alles ruhig.',p3b:'Gut zu wissen, danke!',
 p4:'Prima. Falls doch mal etwas passiert, sagen Sie mir sofort Bescheid. Ich komme öfter zum Tanken vorbei.',
 g0:'Ein schwarzer Wagen mit getönten Scheiben hält an Säule 1. Zwei Männer in Anzügen steigen aus und kommen direkt auf dich zu.',
 g1:'Schöne Tankstelle haben Sie hier. Wirklich schön. Ich bin Vito, und das ist mein Freund Sal.',
 g2:'Wir tanken ab jetzt öfter hier. Und unter Freunden zahlt man nicht, verstehen Sie?',
 g3:'Sie machen uns doch sicher den Tank voll. Ist nur zu Ihrem Besten.',
 g3a:'Na gut ... dieses eine Mal.',g3b:'Nein. Hier zahlt jeder für seinen Sprit.',
 g4a:'Sehr vernünftig. Wir sehen uns.',
 g4b:'Schade. Wirklich schade. Es wäre doch schlimm, wenn hier mal etwas kaputtgeht ...',g5b:'Wir kommen wieder.',
 g6:'Der schwarze Wagen fährt mit vollem Tank davon, ohne zu bezahlen.',
 q0:'Der Streifenwagen von {beckerT} hält wieder an deiner Tankstelle.',
 q1:'Hallo nochmal! Ich wollte nur kurz nachfragen: Ist bei Ihnen alles in Ordnung?',
 q2a:'Ehrlich gesagt nein. Zwei Männer in Anzügen wollten gratis tanken und haben mir gedroht.',q2b:'Ja, alles gut.',
 q3a:'Vito und Sal? Die suchen wir schon länger. Die verlangen in der ganzen Gegend Schutzgeld.',
 q4a:'Wenn die wiederkommen, halten Sie sie hin und rufen Sie mich sofort an. Wir sind in zwei Minuten da.',
 q5a:'Mach ich. Danke!',
 q3b:'Na dann. Mein Angebot steht: Wenn etwas ist, melden Sie sich.',
 r0:'Der schwarze Wagen ist wieder da. Vito und Sal kommen in den Laden, diesmal ohne zu lächeln.',
 r1:'Da sind wir wieder. Wir haben nachgedacht: Ab jetzt kostet unser Schutz {x} pro Woche.',
 r2:'Damit hier nichts ... passiert. Sie verstehen.',
 r3a:'Ich hole das Geld aus dem Büro ... (heimlich die Polizei rufen)',r3b:'Hier, nehmt das Geld.',
 r4a:'Im Büro wählst du leise die Nummer von {beckerT}. „Sie sind da“, flüsterst du.',
 r5a:'Wo bleibt das Geld? Wir haben nicht den ganzen Tag Zeit!',
 r6a:'Draußen heulen Sirenen. Zwei Streifenwagen blockieren die Ausfahrt.',
 r7a:'Polizei! Hände hoch, Vito. Sal, du auch. Das Spiel ist aus.',
 r8a:'Verdammt ...',
 r9a:'Danke für Ihren Mut. Die beiden werden hier niemanden mehr belästigen. Die Stadt hat eine Belohnung ausgesetzt: {x}.',
 r10a:'Ich hab alles gesehen! Das spricht sich herum, jetzt kommen noch mehr Leute zu dir.',
 r11a:'Endlich kehrt Ruhe ein bei {name}.',
 r4b:'Kluge Entscheidung. Bis nächste Woche.',
 rcReward:'Belohnungen & Prämien',rcExt:'Schutzgeld',
 nw_gang_h:'Schutzgeld-Bande an Tankstelle gefasst',
 nw_gang_t:'Dank des mutigen Betreibers von {name} konnte die Polizei zwei lange gesuchte Erpresser festnehmen. {beckerT}: „Ohne diesen Anruf hätten wir sie nie erwischt.“ Die Nachbarn sind stolz.',
 rv_gang:'Unfreundlicher Besitzer. Nicht zu empfehlen.',
 c_lena:'{lena}',r_lena:'Kundin',c_opa:'{opa}',r_opa:'Stammkunde',c_biker:'{biker}',r_biker:'Motorradfahrer',c_tourist:'Luigi',r_tourist:'Tourist aus Italien',c_student:'{student}',r_student:'Student',c_mum:'{mum}',r_mum:'Kundin',
 m_flap_0:'Eine junge Frau steht ratlos neben ihrem Mietwagen und winkt dich heran.',
 m_flap_1:'Entschuldigung ... wie geht bei diesem Auto die Tankklappe auf? Ich suche seit fünf Minuten.',
 m_flap_a:'Einfach kurz auf die Klappe drücken. So!',m_flap_b:'Unten links am Fahrersitz ist ein kleiner Hebel.',m_flap_c:'Keine Ahnung, sorry.',
 m_flap_a2:'Klick! Oh, wie peinlich. Danke, Sie sind ein Schatz! Hier, für die Kaffeekasse.',m_flap_b2:'Gefunden! Wer denkt sich so etwas aus? Danke!',m_flap_c2:'Na toll ... dann frage ich mal in der Werkstatt gegenüber.',
 m_fuel_0:'Ein älterer Herr mit Schiebermütze kommt mit dem Zapfhahn in der Hand zu dir.',
 m_fuel_1:'Mein Enkel sagt, ich soll Diesel tanken. Aber auf dem Tankdeckel steht „Super“. Was stimmt denn nun?',
 m_fuel_a:'Immer das, was am Tankdeckel steht. Also Super!',m_fuel_b:'Ihr Enkel wird es schon wissen. Diesel!',
 m_fuel_a2:'Gut, dass ich gefragt habe! Der Bengel kriegt heute Abend was zu hören.',
 m_fuel_b2:'Zwei Stunden später ruft {deniz} an: Er musste ein Auto mit Diesel im Benzintank abschleppen. {opa} ist gar nicht begeistert.',
 m_air_0:'Ein Mann in Lederjacke hält mit seinem Pick-up. Hinten auf der Ladefläche steht ein Motorrad mit plattem Reifen.',
 m_air_1:'Moin! Wo kann ich hier Luft aufpumpen? Der Hinterreifen ist fast platt.',
 m_air_a:'Der Kompressor steht hinten links. Kostet nichts.',m_air_b:'Luft gibt es bei uns gegen eine kleine Gebühr.',
 m_air_a2:'Kostenlos? Respekt! Das erzähle ich meinem Motorradclub.',m_air_b2:'Für Luft bezahlen ... na gut, hier.',
 m_castle_0:'Ein Kleinbus voller Touristen hält an. Ein Mann mit Sonnenhut und Kamera steigt aus.',
 m_castle_1:'Hallo! Ist das der Weg zum Schloss? Mein Navi ist ... wie sagt man ... kaputto.',
 m_castle_a:'Zwei Kilometer geradeaus, dann links beim Hof von {klaus}.',m_castle_b:'Kommen Sie erst mal rein, ich zeichne Ihnen den Weg auf.',
 m_castle_a2:'Grazie mille! Für Sie, eine kleine Mancia!',m_castle_b2:'Wunderbar! Dann trinken wir alle noch einen Kaffee!',
 m_myth_0:'Ein Student mit Kopfhörern um den Hals tankt sein winziges Stadtauto und schaut nachdenklich auf die Zapfsäule.',
 m_myth_1:'Sagen Sie mal: Stimmt es, dass man morgens mehr Liter bekommt, weil der Sprit kälter ist?',
 m_myth_a:'Ein bisschen schon, aber der Unterschied ist winzig.',m_myth_b:'Nein, das ist ein Märchen.',
 m_myth_a2:'Ha, dann hat mein Physikprofessor ja recht. Ein bisschen.',m_myth_b2:'Wusste ich es doch! Dann tanke ich ab jetzt ausgeschlafen.',
 m_dog_0:'Eine Frau läuft aufgeregt über den Hof und ruft immer wieder: „Keks! Keks!“',
 m_dog_1:'Haben Sie einen kleinen braunen Hund gesehen? Er heißt Keks und ist vorhin aus dem Auto gesprungen!',
 m_dog_a:'Ich schaue hinter dem Shop nach.',m_dog_b:'Tut mir leid, nein.',
 m_dog_a2:'Hinter den Gasflaschen sitzt Keks und kaut zufrieden auf einer Brezel.',m_dog_a3:'Keks! Danke, danke! Die Brezel zahle ich natürlich, und einen Kaffee nehme ich auch.',
 m_dog_b2:'Oh nein ... ich suche weiter.',m_dog_b3:'Zehn Minuten später hörst du ein glückliches Bellen. Keks ist wieder da.',
 m_ev_0:'Eine Frau in einem Cabrio hält an, steigt aber nicht an der Säule aus.',
 m_ev_1:'Haben Sie hier eigentlich auch eine Ladesäule für Elektroautos? Mein Mann will unbedingt eins kaufen.',
 m_ev_a:'Noch nicht, aber ich denke darüber nach!',m_ev_b:'Hier gibt es nur echten Sprit.',
 m_ev_a2:'Dann komme ich wieder, wenn es so weit ist. Heute tanke ich noch einmal Super.',m_ev_b2:'Ganz schön altmodisch. Na gut, einen Kaffee nehme ich trotzdem.',},
en:{you:'You',
 c_vlog:'{vlog}',r_vlog:'vlogger',c_fire:'{fire}',r_fire:'fire brigade',c_groom:'{groom}',r_groom:'groom',c_bride:'{bride}',r_bride:'bride',rcSafety:'Fire safety',rcRepair:'Repairs',
 vl0:'A brightly painted camper van with a camera on the roof pulls in. A young woman holds her phone up on a selfie stick.',
 vl1:'What’s up, people! {vlog} here from {chan}! Today I’m testing the gas stations around here. Can I film at yours?',
 vl2a:'Sure, start filming!',vl2b:'No cameras here, please.',vl3a:'Awesome! Show me how fast you can fill up!',vl3b:'Okay, shame. Peace!',
 vl4:'{vlog} is back and holds out the phone with a big grin.',vl5:'Look! My video about {name} already has 200,000 views. Everyone wants to fill up here today!',
 vl6:'This time {vlog} brings a box full of T-shirts.',vl7:'Merch time! Your logo is on the shirts. Shall we sell them together? Half is yours.',
 vl8a:'Sure, let’s split it!',vl8b:'I’d rather not sell anything.',vl9a:'Deal! The first ones are gone already. Here, {x} for you.',vl9b:'No worries, I’ll give them to my fans for free.',
 fi0:'A fire engine with a ladder on the roof turns onto the forecourt. A man in a red helmet gets out.',
 fi1:'{fire}, volunteer fire brigade. This week we’re checking safety at every gas station.',
 fi2:'You don’t have fire extinguishers at your pumps. For {x} we’ll fully equip you. Are you in?',
 fi3a:'Yes, safety first.',fi3b:'Too expensive for me.',fi4a:'Very sensible. From now on we’ll always fill up with you too.',fi4b:'Your call. Let’s hope nothing happens.',
 fi5:'The whole fire crew comes to fill up. The firefighters buy coffee for the entire station.',fi6:'Thanks! Without a gas station nearby we’d be stuck.',
 fi7:'Suddenly smoke pours from under the bonnet of a car at pump 2! The driver jumps out in a panic.',
 fi8a:'You grab the new fire extinguisher right away. A hiss, and the fire is out.',fi9a:'I heard it on the radio. Great reaction! That’s exactly what the extinguishers were for.',
 fi8b:'No extinguisher within reach! You call the fire brigade, and by the time they arrive the pump is damaged.',fi9b:'That could have been worse. The repair will cost you {x}. Think about those extinguishers!',
 wd0:'Honking, a white wedding car with ribbons rolls onto the forecourt, followed by a long convoy.',
 wd1:'Hi! I’m {groom}, and this is {bride}. We’re getting married today, and all the cars still need fuel!',wd2:'Can you help us? The party starts in an hour!',
 wd3a:'Congratulations! I’ll fill everyone up as fast as I can.',wd3b:'Sorry, it’s too busy today.',
 wd4a:'Thank you! Whoever gets filled up quickly will tip, and there’s wedding cake for you.',wd4b:'Oh no ... we’ll go to the competition then.',
 wd5:'There’s a card in the letterbox with a photo: the newlyweds in front of your station.',wd6:'Thank you for saving our big day! The photo even made it into the newspaper.',
 wd7:'{groom} and {bride} drop by with the whole family.',wd8:'My sister is getting married next month. We told everyone: fuel only at {name}!',
 c_mia:'{mia}',r_mia:'food truck',c_rally:'{rally}',r_rally:'team manager',c_taxi:'{taxi}',r_taxi:'taxi company owner',rcRent:'Food truck pitch fee',
 fd0:'A colourful food truck rolls onto the forecourt and stops at the edge. A young woman in a chef’s hat jumps out.',
 fd1:'Hi! I’m {mia} and I sell the best {dish} around. Can I park my truck here on your forecourt?',
 fd2:'I’ll pay you {x} a day for the spot. And my customers will surely fill up with you too!',
 fd3a:'Sure, park right there!',fd3b:'Rather not, sorry.',fd4a:'Great! I’ll start tomorrow. You’ll love the smell.',fd4b:'Shame. Maybe another time!',
 fd5:'Suddenly the food truck goes dark. {mia} comes running over with an extension cable.',
 fd6:'My generator broke! Can I plug into your power? Otherwise all the {dish} go cold.',
 fd7a:'Of course, plug in. It’s on the house.',fd7b:'Sure, but power costs extra.',fd8a:'You’re an angel! I’ll tell all my customers about you.',fd8b:'I see ... here, {x} for the power.',
 fd9:'In the evening fairy lights hang over the forecourt. {mia} has thrown a street party, and half the town is here.',
 fd10:'Look at this! Everyone wants {dish}, and then they fill up with you. Today will be a record day!',fd11:'It hasn’t been this busy here in forty years!',
 ry0:'A rally car with the number 27 roars onto the forecourt. A van full of tyres pulls up behind it.',
 ry1:'Hi! {rally}, team manager of {team}. Next week the rally goes right past your station.',
 ry2:'We need a service stop for our cars. They burn a lot of Super Plus and tip well if it’s quick. Are you in?',
 ry3a:'Sure, count me in!',ry3b:'Too loud for me.',ry4a:'Perfect! From now on our training cars will stop by often.',ry4b:'Shame, we’ll drive on then.',
 ry5:'It’s rally day! Spectators line the road, and one rally car after another pulls in to fill up.',
 ry6:'Every second counts now! Fill up fast and you’ll get a nice tip.',
 ry7:'{rally} walks onto the forecourt carrying a huge trophy.',ry8:'We won! And from now on, the {name} logo is on our car.',
 ry9:'Here, {x} prize money for the best service stop of the whole rally!',
 tx0:'A yellow taxi stops at pump 1. A man in a flat cap gets out and studies the price sign.',
 tx1:'{taxi}, I own the taxi company in town. Twelve cars that need fuel every day.',
 tx2:'Give us 5 % off and all my drivers will fill up only with you. Deal?',
 tx3a:'Deal!',tx3b:'No discounts here.',tx4a:'Handshake! My drivers start coming tomorrow.',tx4b:'Fine. The competition will be happy.',
 tx5:'{taxi} comes over with a backpack. A passenger left it in one of his taxis.',
 tx6:'There’s a laptop in it and an envelope with money. Can you keep it until someone comes for it?',
 tx7a:'Of course. I’ll call the police right away so the owner gets it back.',tx7b:'Just put it behind the till.',
 tx8a:'An hour later a relieved student picks up her backpack and leaves {x} as a finder’s reward.',tx8b:'In the evening the owner picks it up and thanks you warmly.',
 tx9:'{taxi} comes over carrying a cake. The icing says: “Thank you!”',
 tx10:'My drivers love your station. We bought three new cars, and they all fill up here!',narr:'',next:'Next',
 c_helga:'{helgaT}',r_helga:'farm shop next door',c_klaus:'{klausT}',r_klaus:'farm behind the hill',c_deniz:'{deniz}',r_deniz:'garage across the road',
 c_becker:'{beckerT}',r_becker:'police',c_vito:'Vito',r_vito:'stranger',c_sal:'Sal',r_sal:'stranger',
 n0:'You have barely unlocked the door when the first neighbors drop by.',
 n1:'Hello, young one! I’m {helga}, I run the farm shop right next door. How lovely that {name} is open again!',
 n2:'A tip from me: open your little shop soon. In the morning people want their coffee, and never let the shelves run empty.',
 n3:'Morning! {klaus}, my farm is behind the hill. My tractor will be filling up here a lot.',
 n4:'Read the newspaper every week. When a refinery burns or the harvest starts, diesel gets expensive. That’s when you can raise your prices.',
 n5:'Hey, I’m {deniz}, I own the garage across the road. Word travels fast around here.',
 n6:'Serve people quickly and keep your prices fair. Good reviews bring you more customers every day. And when it gets too busy, hire a pump attendant.',
 n7:'Thank you all, that really helps! Come by for a coffee anytime.',
 n8:'We will. Good luck, dear!',
 nh0:'An elderly lady with a basket full of apples comes over from the farm shop next door.',
 nthx:'Thank you, {helga}! I’ll remember that.',
 nk0:'A tractor chugs onto the forecourt. A farmer in a straw hat climbs down and tips his hat in greeting.',
 nthx2:'Thanks for the tip, {klaus}!',
 nd0:'A young man in work overalls comes over from the garage across the road, wiping his hands on a rag.',
 h0:'The black car is back again. Vito and Sal fill up without asking.',
 h1:'Here we are again. Friends visit each other, you know.',
 h2:'Just put it on our tab, yes? Oh wait, we don’t pay.',
 h3a:'This can’t go on!',h3b:'(Say nothing)',
 h4a:'Easy now. Soon we’ll talk about some real business.',
 h4b:'Good boy.',
 p0:'A patrol car pulls up at pump 1. An officer gets out and walks over with a smile.',
 p1:'Good day! {beckerT}. I wanted to introduce myself, I patrol this road every day.',
 p2:'Welcome to our little town! Is business picking up?',
 p3:'Any problems around here? Strange customers, trouble at the till?',
 p3a:'No, everything has been quiet so far.',p3b:'Good to know, thanks!',
 p4:'Great. If anything does happen, let me know right away. I stop by to fill up quite often.',
 g0:'A black car with tinted windows stops at pump 1. Two men in suits get out and walk straight up to you.',
 g1:'Nice station you have here. Really nice. I’m Vito, and this is my friend Sal.',
 g2:'We’ll be filling up here a lot from now on. And friends don’t pay friends, you understand?',
 g3:'You’ll fill our tank for us, surely. It’s for your own good.',
 g3a:'Fine ... just this once.',g3b:'No. Everyone pays for their fuel here.',
 g4a:'Very sensible. See you around.',
 g4b:'Shame. Real shame. It would be terrible if something here got broken ...',g5b:'We’ll be back.',
 g6:'The black car drives off with a full tank, without paying.',
 q0:'{beckerT}’s patrol car stops at your station again.',
 q1:'Hello again! Just checking in: is everything all right here?',
 q2a:'Honestly, no. Two men in suits wanted free fuel and threatened me.',q2b:'Yes, all good.',
 q3a:'Vito and Sal? We’ve been after them for a while. They demand protection money all over the area.',
 q4a:'If they come back, stall them and call me right away. We can be here in two minutes.',
 q5a:'I will. Thank you!',
 q3b:'All right then. My offer stands: if anything comes up, give me a call.',
 r0:'The black car is back. Vito and Sal walk into the shop, and this time they aren’t smiling.',
 r1:'Here we are again. We’ve been thinking: from now on our protection costs {x} a week.',
 r2:'So that nothing ... happens here. You understand.',
 r3a:'I’ll get the money from the office ... (secretly call the police)',r3b:'Here, take the money.',
 r4a:'In the office you quietly dial {beckerT}’s number. “They’re here,” you whisper.',
 r5a:'Where’s the money? We don’t have all day!',
 r6a:'Sirens wail outside. Two patrol cars block the exit.',
 r7a:'Police! Hands up, Vito. You too, Sal. Game over.',
 r8a:'Damn ...',
 r9a:'Thank you for your courage. These two won’t bother anyone here again. The town has put up a reward: {x}.',
 r10a:'I saw everything! Word will get around, even more people will come to you now.',
 r11a:'At last, peace returns to {name}.',
 r4b:'Smart choice. See you next week.',
 rcReward:'Rewards & prizes',rcExt:'Protection money',
 nw_gang_h:'Protection racket gang caught at gas station',
 nw_gang_t:'Thanks to the brave owner of {name}, police arrested two long-wanted extortionists. {beckerT}: “Without that phone call we would never have caught them.” The neighbors are proud.',
 rv_gang:'Unfriendly owner. Would not recommend.',
 c_lena:'{lena}',r_lena:'customer',c_opa:'{opa}',r_opa:'regular',c_biker:'{biker}',r_biker:'biker',c_tourist:'Luigi',r_tourist:'tourist from Italy',c_student:'{student}',r_student:'student',c_mum:'{mum}',r_mum:'customer',
 m_flap_0:'A young woman stands helplessly next to her rental car and waves you over.',
 m_flap_1:'Excuse me ... how do you open the fuel flap on this car? I’ve been looking for five minutes.',
 m_flap_a:'Just press the flap once. Like this!',m_flap_b:'There’s a little lever down by the driver’s seat.',m_flap_c:'No idea, sorry.',
 m_flap_a2:'Click! Oh, how embarrassing. Thank you, you’re a star! Here, for the coffee jar.',m_flap_b2:'Found it! Who comes up with this? Thanks!',m_flap_c2:'Great ... I’ll ask at the garage across the road then.',
 m_fuel_0:'An elderly gentleman in a flat cap walks over with the fuel nozzle in his hand.',
 m_fuel_1:'My grandson says I should fill up with diesel. But the fuel cap says “Super”. Which is it?',
 m_fuel_a:'Always what it says on the fuel cap. So Super!',m_fuel_b:'Your grandson will know. Diesel!',
 m_fuel_a2:'Good thing I asked! That boy is in for an earful tonight.',
 m_fuel_b2:'Two hours later {deniz} calls: he had to tow a car with diesel in its petrol tank. {opa} is not pleased at all.',
 m_air_0:'A man in a leather jacket pulls up in his pickup. On the back sits a motorbike with a flat tire.',
 m_air_1:'Hey! Where can I pump up a tire around here? My rear one is nearly flat.',
 m_air_a:'The compressor is round the back on the left. It’s free.',m_air_b:'Air is available for a small fee.',
 m_air_a2:'Free? Respect! I’ll tell my motorbike club.',m_air_b2:'Paying for air ... fine, here you go.',
 m_castle_0:'A minibus full of tourists stops. A man with a sun hat and a camera climbs out.',
 m_castle_1:'Ciao! Is this the way to the castle? My navigator is ... how you say ... kaputto.',
 m_castle_a:'Two kilometers straight on, then left at {klaus}’s farm.',m_castle_b:'Come inside, I’ll draw you the way.',
 m_castle_a2:'Grazie mille! For you, a little mancia!',m_castle_b2:'Wonderful! Then we all have a coffee first!',
 m_myth_0:'A student with headphones round his neck fills up his tiny city car and looks thoughtfully at the pump.',
 m_myth_1:'Tell me: is it true you get more liters in the morning because the fuel is colder?',
 m_myth_a:'A little, but the difference is tiny.',m_myth_b:'No, that’s a fairy tale.',
 m_myth_a2:'Ha, so my physics professor is right. A little.',m_myth_b2:'I knew it! Then I’ll fill up after a good night’s sleep from now on.',
 m_dog_0:'A woman runs across the forecourt calling again and again: “Biscuit! Biscuit!”',
 m_dog_1:'Have you seen a little brown dog? His name is Biscuit and he jumped out of the car a moment ago!',
 m_dog_a:'I’ll look behind the shop.',m_dog_b:'Sorry, no.',
 m_dog_a2:'Behind the gas bottles sits Biscuit, happily chewing on a pretzel.',m_dog_a3:'Biscuit! Thank you, thank you! I’ll pay for the pretzel of course, and I’ll take a coffee too.',
 m_dog_b2:'Oh no ... I’ll keep looking.',m_dog_b3:'Ten minutes later you hear a happy bark. Biscuit is back.',
 m_ev_0:'A woman in a convertible pulls in but doesn’t stop at a pump.',
 m_ev_1:'Do you have a charging point for electric cars here? My husband really wants to buy one.',
 m_ev_a:'Not yet, but I’m thinking about it!',m_ev_b:'Only real fuel here.',
 m_ev_a2:'Then I’ll come back when it’s ready. Today I’ll fill up with Super one more time.',m_ev_b2:'Quite old-fashioned. Fine, I’ll have a coffee anyway.',},
tr:{you:'Sen',
 c_vlog:'{vlog}',r_vlog:'vlogger',c_fire:'{fire}',r_fire:'itfaiye',c_groom:'{groom}',r_groom:'damat',c_bride:'{bride}',r_bride:'gelin',rcSafety:'Yangın güvenliği',rcRepair:'Tamir',
 vl0:'Rengârenk boyalı, tepesinde kamera olan bir karavan duruyor. Genç bir adam selfie çubuğundaki telefonu havaya kaldırıyor.',
 vl1:'Naber millet! Ben {chan} kanalından {vlog}! Bugün bölgedeki benzinlikleri test ediyorum. Senin istasyonunda çekim yapabilir miyim?',
 vl2a:'Tabii, çekmeye başla!',vl2b:'Burada kamera istemiyorum.',vl3a:'Süper! Bakalım ne kadar hızlı dolduracaksın!',vl3b:'Tamam, yazık. Görüşürüz!',
 vl4:'{vlog} geri döndü ve sırıtarak telefonu sana uzatıyor.',vl5:'Bak! {name} hakkındaki videom şimdiden 200.000 kez izlendi. Bugün herkes burada yakıt almak istiyor!',
 vl6:'Bu sefer {vlog} bir kutu dolusu tişört getirmiş.',vl7:'Merch zamanı! Tişörtlerde senin logon var. Birlikte satalım mı? Yarısı senin.',
 vl8a:'Tabii, paylaşalım!',vl8b:'Ben bir şey satmak istemem.',vl9a:'Anlaştık! İlkleri çoktan bitti. Al, bu da senin payın: {x}.',vl9b:'Sorun değil, hayranlarıma hediye ederim.',
 fi0:'Tepesinde merdiven olan bir itfaiye aracı istasyona dönüyor. Kırmızı kasklı bir adam iniyor.',
 fi1:'Ben {fire}, gönüllü itfaiye. Bu hafta bütün benzinliklerde güvenlik kontrolü yapıyoruz.',
 fi2:'Pompalarında yangın söndürücü yok. {x} karşılığında seni tamamen donatırız. Var mısın?',
 fi3a:'Evet, önce güvenlik.',fi3b:'Bana çok pahalı.',fi4a:'Çok mantıklı. Bundan sonra biz de hep senden yakıt alacağız.',fi4b:'Sen bilirsin. Umarız bir şey olmaz.',
 fi5:'Bütün itfaiye ekibi yakıt almaya geliyor. İtfaiyeciler bütün istasyon için kahve alıyor.',fi6:'Teşekkürler! Yakında bir benzinlik olmasa işimiz zordu.',
 fi7:'Birden 2 numaralı pompadaki bir arabanın kaputundan duman çıkıyor! Sürücü panikle dışarı atlıyor.',
 fi8a:'Hemen yeni yangın söndürücüyü kapıyorsun. Bir fıss sesi ve yangın sönüyor.',fi9a:'Telsizden duydum. Harika müdahale! Söndürücüler tam bunun içindi.',
 fi8b:'Yakında yangın söndürücü yok! İtfaiyeyi arıyorsun, onlar gelene kadar pompa hasar görüyor.',fi9b:'Daha kötü olabilirdi. Tamiri sana {x} tutacak. Söndürücüleri unutma!',
 wd0:'Kornalar eşliğinde kurdeleli beyaz bir gelin arabası istasyona giriyor, arkasında uzun bir konvoy var.',
 wd1:'Merhaba! Ben {groom}, bu da {bride}. Bugün evleniyoruz ve bütün arabaların hâlâ yakıta ihtiyacı var!',wd2:'Bize yardım eder misin? Düğün bir saat sonra başlıyor!',
 wd3a:'Tebrikler! Herkesi elimden geldiğince hızlı doldururum.',wd3b:'Kusura bakmayın, bugün çok yoğunuz.',
 wd4a:'Teşekkürler! Hızlı dolduranlara bahşiş var, sana da düğün pastası!',wd4b:'Olamaz ... o zaman rakibe gideriz.',
 wd5:'Posta kutusunda fotoğraflı bir kart var: yeni evliler senin istasyonunun önünde.',wd6:'Büyük günümüzü kurtardığın için teşekkürler! Fotoğraf gazetede bile çıktı.',
 wd7:'{groom} ve {bride} bütün aileyle uğruyor.',wd8:'Kız kardeşim gelecek ay evleniyor. Herkese söyledik: yakıt sadece {name} istasyonundan!',
 c_mia:'{mia}',r_mia:'yemek kamyonu',c_rally:'{rally}',r_rally:'takım şefi',c_taxi:'{taxi}',r_taxi:'taksi firması sahibi',rcRent:'Yemek kamyonu yer parası',
 fd0:'Rengârenk bir yemek kamyonu istasyona girip kenarda duruyor. Aşçı şapkalı genç bir kadın atlıyor.',
 fd1:'Merhaba! Ben {mia}. Bölgenin en iyi {dish} bende. Kamyonumu senin istasyonuna park edebilir miyim?',
 fd2:'Sana her gün {x} yer parası öderim. Müşterilerim de mutlaka senden yakıt alır!',
 fd3a:'Tabii, buyur park et!',fd3b:'Olmaz, kusura bakma.',fd4a:'Süper! Yarın başlıyorum. Kokusuna bayılacaksın.',fd4b:'Yazık. Belki başka zaman!',
 fd5:'Yemek kamyonunun ışıkları birden sönüyor. {mia} elinde uzatma kablosuyla koşarak geliyor.',
 fd6:'Jeneratörüm bozuldu! Senin elektriğine bağlanabilir miyim? Yoksa bütün {dish} soğuyacak.',
 fd7a:'Tabii, tak. Benden olsun.',fd7b:'Olur ama elektrik ayrıca ücretli.',fd8a:'Sen bir meleksin! Bütün müşterilerime anlatacağım.',fd8b:'Anladım ... al, elektrik için {x}.',
 fd9:'Akşam istasyonun üstünde ışık zincirleri yanıyor. {mia} sokak şenliği düzenledi, kasabanın yarısı burada.',
 fd10:'Şuna bak! Herkes {dish} istiyor, sonra da senden yakıt alıyor. Bugün rekor gün olacak!',fd11:'Kırk yıldır burada bu kadar kalabalık görmedim!',
 ry0:'Üzerinde 27 numara yazan bir ralli arabası kükreyerek istasyona giriyor. Arkasında lastik dolu bir kamyonet duruyor.',
 ry1:'Selam! Ben {rally}, {team} takım şefi. Gelecek hafta ralli tam senin istasyonunun önünden geçiyor.',
 ry2:'Arabalarımız için bir servis noktası arıyoruz. Çok Süper Plus yakarlar ve hızlı olursa iyi bahşiş verirler. Var mısın?',
 ry3a:'Tabii, varım!',ry3b:'Bu bana fazla gürültülü.',ry4a:'Harika! Bundan sonra antrenman arabalarımız sık sık uğrayacak.',ry4b:'Yazık, o zaman yolumuza devam ederiz.',
 ry5:'Bugün ralli günü! Seyirciler yol kenarında, ralli arabaları birbiri ardına yakıt almaya giriyor.',
 ry6:'Şimdi her saniye önemli! Hızlı doldurursan güzel bahşiş var.',
 ry7:'{rally} kocaman bir kupayla istasyona geliyor.',ry8:'Kazandık! Ve bundan sonra arabamızın üstünde {name} logosu var.',
 ry9:'Al, bütün rallinin en iyi servis noktası için {x} ödül!',
 tx0:'Sarı bir taksi 1 numaralı pompada duruyor. Kasketli bir adam iniyor ve fiyat tabelasını inceliyor.',
 tx1:'Ben {taxi}, kasabadaki taksi firması benim. Her gün yakıt alması gereken on iki araba.',
 tx2:'Bize %5 indirim yaparsan bütün şoförlerim sadece senden yakıt alır. Anlaştık mı?',
 tx3a:'Anlaştık!',tx3b:'Bende indirim yok.',tx4a:'El sıkıştık! Şoförlerim yarından itibaren geliyor.',tx4b:'Peki. Rakipler sevinecek.',
 tx5:'{taxi} elinde bir sırt çantasıyla geliyor. Bir yolcu onu taksisinde unutmuş.',
 tx6:'İçinde bir laptop ve para dolu bir zarf var. Biri gelene kadar saklayabilir misin?',
 tx7a:'Tabii. Hemen polisi arayayım da sahibine ulaşsın.',tx7b:'Kasanın arkasına bırak gitsin.',
 tx8a:'Bir saat sonra rahatlamış bir öğrenci çantasını alıyor ve {x} bulma ödülü bırakıyor.',tx8b:'Akşam sahibi çantayı alıyor ve içtenlikle teşekkür ediyor.',
 tx9:'{taxi} elinde bir pastayla geliyor. Üstünde kremayla “Teşekkürler!” yazıyor.',
 tx10:'Şoförlerim istasyonuna bayılıyor. Üç yeni araba aldık, hepsi burada yakıt alıyor!',narr:'',next:'İleri',
 c_helga:'{helgaT}',r_helga:'yandaki çiftlik dükkanı',c_klaus:'{klausT}',r_klaus:'tepenin arkasındaki çiftlik',c_deniz:'Deniz',r_deniz:'karşıdaki tamirhane',
 c_becker:'{beckerT}',r_becker:'polis',c_vito:'Vito',r_vito:'yabancı',c_sal:'Sal',r_sal:'yabancı',
 n0:'Kapıyı daha yeni açmışken ilk komşular uğruyor.',
 n1:'Merhaba evladım! Ben {helga}, hemen yandaki çiftlik dükkanı benim. {name} yeniden açılmış, ne güzel!',
 n2:'Benden bir tavsiye: küçük marketini bir an önce aç. Sabahları herkes kahvesini ister, rafları da asla boş bırakma.',
 n3:'Günaydın! Ben {klaus}, çiftliğim tepenin arkasında. Traktörüm burada sık sık yakıt alacak.',
 n4:'Gazeteyi her hafta oku. Bir rafineri yanarsa ya da hasat başlarsa dizel pahalanır. İşte o zaman fiyatlarını yükseltebilirsin.',
 n5:'Selam, ben Deniz, karşıdaki tamirhane benim. Burada her şey çabuk duyulur.',
 n6:'İnsanlara hızlı hizmet et ve fiyatlarında adil ol. İyi yorumlar her gün daha çok müşteri getirir. İş çok yoğunlaşırsa bir pompacı al.',
 n7:'Hepinize teşekkürler, çok işime yarar! Bir kahveye beklerim.',
 n8:'Geliriz. Bol şans, evladım!',
 nh0:'Elinde elma dolu bir sepetle yaşlı bir hanım yandaki çiftlik dükkanından geliyor.',
 nthx:'Teşekkürler {helga}! Bunu aklımda tutacağım.',
 nk0:'Bir traktör takır takır istasyona giriyor. Hasır şapkalı bir çiftçi iniyor ve selam vermek için şapkasına dokunuyor.',
 nthx2:'Tavsiye için teşekkürler {klaus}!',
 nd0:'İş tulumlu genç bir adam, ellerini bir bezle silerek karşıdaki tamirhaneden geliyor.',
 h0:'Siyah araba yine geldi. Vito ve Sal sormadan depolarını dolduruyor.',
 h1:'Yine biz geldik. Arkadaşlar birbirini ziyaret eder.',
 h2:'Hesabımıza yazın, olur mu? Ah doğru, biz ödemiyoruz.',
 h3a:'Bu böyle devam edemez!',h3b:'(Hiçbir şey söyleme)',
 h4a:'Sakin ol. Yakında gerçek bir iş konuşacağız.',
 h4b:'Uslu çocuk.',
 p0:'Bir polis arabası 1 numaralı pompaya yanaşıyor. Bir polis iner ve gülümseyerek sana doğru gelir.',
 p1:'İyi günler! Ben {beckerT}. Kendimi tanıtmak istedim, bu yolda her gün devriye geziyorum.',
 p2:'Kasabamıza hoş geldiniz! İşler iyi gidiyor mu?',
 p3:'Burada bir sorun var mı? Garip müşteriler, kasada sorun?',
 p3a:'Hayır, şimdiye kadar her şey sakin.',p3b:'Bunu bilmek güzel, teşekkürler!',
 p4:'Harika. Bir şey olursa hemen bana haber verin. Sık sık yakıt almaya uğrarım.',
 g0:'Camları filmli siyah bir araba 1 numaralı pompada duruyor. Takım elbiseli iki adam inip doğruca sana geliyor.',
 g1:'Güzel bir istasyonunuz var. Gerçekten güzel. Ben Vito, bu da arkadaşım Sal.',
 g2:'Bundan sonra burada sık sık yakıt alacağız. Arkadaşlar arasında para ödenmez, anlıyorsunuz değil mi?',
 g3:'Depomuzu dolduracaksınız, değil mi? Sizin iyiliğiniz için.',
 g3a:'Peki ... sadece bu seferlik.',g3b:'Hayır. Burada herkes yakıtının parasını öder.',
 g4a:'Çok mantıklı. Görüşürüz.',
 g4b:'Yazık. Gerçekten yazık. Burada bir şeyler kırılsa ne kötü olurdu ...',g5b:'Yine geleceğiz.',
 g6:'Siyah araba dolu depoyla, parasını ödemeden uzaklaşıyor.',
 q0:'{beckerT}’ın devriye arabası yine istasyonunda duruyor.',
 q1:'Yine merhaba! Sadece sormak istedim: burada her şey yolunda mı?',
 q2a:'Açıkçası hayır. Takım elbiseli iki adam bedava yakıt istedi ve beni tehdit etti.',q2b:'Evet, her şey yolunda.',
 q3a:'Vito ve Sal mi? Uzun zamandır onları arıyoruz. Bütün bölgede haraç topluyorlar.',
 q4a:'Yine gelirlerse onları oyalayın ve hemen beni arayın. İki dakikada orada oluruz.',
 q5a:'Tamam. Teşekkürler!',
 q3b:'Peki o zaman. Teklifim geçerli: bir şey olursa bana haber verin.',
 r0:'Siyah araba geri döndü. Vito ve Sal markete giriyor, bu sefer gülümsemiyorlar.',
 r1:'Yine biz geldik. Düşündük de: bundan sonra korumamız haftada {x}.',
 r2:'Burada bir şey ... olmasın diye. Anlıyorsunuz.',
 r3a:'Parayı ofisten getireyim ... (gizlice polisi ara)',r3b:'Alın, işte para.',
 r4a:'Ofiste sessizce {beckerT}’ın numarasını çevirirsin. “Buradalar,” diye fısıldarsın.',
 r5a:'Para nerede kaldı? Bütün günümüz yok!',
 r6a:'Dışarıda sirenler çalıyor. İki polis arabası çıkışı kapatıyor.',
 r7a:'Polis! Eller yukarı, Vito. Sal, sen de. Oyun bitti.',
 r8a:'Kahretsin ...',
 r9a:'Cesaretiniz için teşekkürler. Bu ikisi burada kimseyi bir daha rahatsız etmeyecek. Belediye bir ödül koydu: {x}.',
 r10a:'Her şeyi gördüm! Bu duyulur, artık sana daha çok insan gelecek.',
 r11a:'Sonunda {name} istasyonuna huzur geri dönüyor.',
 r4b:'Akıllıca bir karar. Haftaya görüşürüz.',
 rcReward:'Ödüller ve primler',rcExt:'Haraç',
 nw_gang_h:'Haraç çetesi benzin istasyonunda yakalandı',
 nw_gang_t:'{name} istasyonunun cesur işletmecisi sayesinde polis uzun zamandır aranan iki şantajcıyı yakaladı. {beckerT}: “O telefon olmasaydı onları asla yakalayamazdık.” Komşular gurur duyuyor.',
 rv_gang:'Kaba işletmeci. Tavsiye etmem.',
 c_lena:'{lena}',r_lena:'müşteri',c_opa:'{opa}',r_opa:'müdavim',c_biker:'{biker}',r_biker:'motorcu',c_tourist:'Luigi',r_tourist:'İtalyan turist',c_student:'{student}',r_student:'öğrenci',c_mum:'{mum}',r_mum:'müşteri',
 m_flap_0:'Genç bir kadın kiralık arabasının yanında çaresizce duruyor ve seni çağırıyor.',
 m_flap_1:'Afedersiniz ... bu arabanın depo kapağı nasıl açılıyor? Beş dakikadır arıyorum.',
 m_flap_a:'Kapağa bir kez bastırın yeter. İşte böyle!',m_flap_b:'Sürücü koltuğunun sol altında küçük bir kol var.',m_flap_c:'Hiçbir fikrim yok, kusura bakmayın.',
 m_flap_a2:'Klik! Ay, ne utanç verici. Teşekkürler, çok tatlısınız! Bu da kahve kumbaranız için.',m_flap_b2:'Buldum! Bunu kim düşünüyor? Teşekkürler!',m_flap_c2:'Harika ... o zaman karşıdaki tamirhaneye sorarım.',
 m_fuel_0:'Kasketli yaşlı bir bey elinde pompa tabancasıyla sana geliyor.',
 m_fuel_1:'Torunum dizel almamı söylüyor. Ama depo kapağında “Super” yazıyor. Hangisi doğru?',
 m_fuel_a:'Her zaman depo kapağında yazanı alın. Yani Super!',m_fuel_b:'Torununuz bilir. Dizel!',
 m_fuel_a2:'İyi ki sordum! O velet bu akşam fırçayı yiyecek.',
 m_fuel_b2:'İki saat sonra Deniz arıyor: benzinli depoya dizel konmuş bir arabayı çekmek zorunda kalmış. {opa} hiç memnun değil.',
 m_air_0:'Deri ceketli bir adam pikabıyla duruyor. Kasada lastiği patlak bir motosiklet var.',
 m_air_1:'Selam! Burada nereden hava basabilirim? Arka lastik neredeyse inmiş.',
 m_air_a:'Kompresör arkada solda. Ücretsiz.',m_air_b:'Hava küçük bir ücret karşılığında.',
 m_air_a2:'Bedava mı? Helal olsun! Motor kulübüme anlatacağım.',m_air_b2:'Havaya para vermek ... peki, buyurun.',
 m_castle_0:'Turistlerle dolu bir minibüs duruyor. Hasır şapkalı, fotoğraf makineli bir adam iniyor.',
 m_castle_1:'Merhaba! Kaleye giden yol bu mu? Navigasyonum ... nasıl denir ... kaputto.',
 m_castle_a:'İki kilometre dümdüz, sonra {klaus}’in çiftliğinden sola.',m_castle_b:'Önce içeri buyurun, yolu size çizeyim.',
 m_castle_a2:'Grazie mille! Size küçük bir bahşiş!',m_castle_b2:'Harika! O zaman önce hepimiz bir kahve içelim!',
 m_myth_0:'Boynunda kulaklıkla bir öğrenci minicik şehir arabasına yakıt alıyor ve pompaya düşünceli bakıyor.',
 m_myth_1:'Söyleyin bakalım: sabahları yakıt soğuk olduğu için daha çok litre aldığımız doğru mu?',
 m_myth_a:'Biraz doğru ama fark çok küçük.',m_myth_b:'Hayır, bu bir masal.',
 m_myth_a2:'Ha, demek fizik hocam haklıymış. Biraz.',m_myth_b2:'Biliyordum! O zaman bundan sonra uykumu alıp gelirim.',
 m_dog_0:'Bir kadın telaşla istasyonda koşuyor ve durmadan bağırıyor: “Bisküvi! Bisküvi!”',
 m_dog_1:'Küçük kahverengi bir köpek gördünüz mü? Adı Bisküvi, az önce arabadan atladı!',
 m_dog_a:'Marketin arkasına bakayım.',m_dog_b:'Maalesef görmedim.',
 m_dog_a2:'Tüplerin arkasında Bisküvi oturuyor, keyifle bir simit kemiriyor.',m_dog_a3:'Bisküvi! Teşekkürler, teşekkürler! Simidin parasını tabii ki öderim, bir de kahve alayım.',
 m_dog_b2:'Ah hayır ... aramaya devam edeyim.',m_dog_b3:'On dakika sonra mutlu bir havlama duyuyorsun. Bisküvi geri döndü.',
 m_ev_0:'Üstü açık arabalı bir kadın istasyona giriyor ama pompada durmuyor.',
 m_ev_1:'Burada elektrikli arabalar için şarj istasyonu var mı? Eşim mutlaka bir tane almak istiyor.',
 m_ev_a:'Henüz yok ama düşünüyorum!',m_ev_b:'Burada sadece gerçek yakıt var.',
 m_ev_a2:'O zaman hazır olunca yine gelirim. Bugün son bir kez Super alayım.',m_ev_b2:'Epey eski kafalı. Peki, yine de bir kahve alayım.',},
ru:{"you": "Ты", "narr": "", "next": "Далее", "c_vlog": "{vlog}", "r_vlog": "влогер", "c_fire": "{fire}", "r_fire": "пожарная команда", "c_groom": "{groom}", "r_groom": "жених", "c_bride": "{bride}", "r_bride": "невеста", "rcSafety": "Пожарная безопасность", "rcRepair": "Ремонт", "vl0": "Подъезжает яркий автодом с камерой на крыше. Девушка поднимает телефон на селфи-палке.", "vl1": "Всем привет! Это {vlog}, канал {chan}! Сегодня я тестирую заправки в округе. Можно поснимать у тебя?", "vl2a": "Конечно, снимай!", "vl2b": "Пожалуйста, без камер.", "vl3a": "Супер! Покажи, как быстро ты заправляешь!", "vl3b": "Ладно, жаль. Пока!", "vl4": "{vlog} вернулась и с улыбкой протягивает тебе телефон.", "vl5": "Смотри! Моё видео про {name} уже набрало 200 000 просмотров. Сегодня все хотят заправиться здесь!", "vl6": "На этот раз {vlog} привезла коробку футболок.", "vl7": "Время мерча! На футболках твой логотип. Продадим вместе? Половина твоя.", "vl8a": "Давай, делим пополам!", "vl8b": "Я лучше ничего не буду продавать.", "vl9a": "Договорились! Первые уже разошлись. Вот, {x} тебе.", "vl9b": "Без проблем, подарю их подписчикам.", "fi0": "На заправку заезжает пожарная машина с лестницей на крыше. Выходит мужчина в красной каске.", "fi1": "{fire}, добровольная пожарная команда. На этой неделе мы проверяем безопасность на всех заправках.", "fi2": "У твоих колонок нет огнетушителей. За {x} мы полностью всё оборудуем. Согласен?", "fi3a": "Да, безопасность прежде всего.", "fi3b": "Для меня это слишком дорого.", "fi4a": "Очень разумно. Теперь мы тоже будем заправляться только у тебя.", "fi4b": "Как скажешь. Будем надеяться, что ничего не случится.", "fi5": "Заправиться приезжает вся пожарная команда. Пожарные покупают кофе на всю часть.", "fi6": "Спасибо! Без заправки рядом нам было бы туго.", "fi7": "Вдруг из-под капота машины у колонки 2 валит дым! Водитель в панике выскакивает.", "fi8a": "Ты сразу хватаешь новый огнетушитель. Шипение — и огонь потушен.", "fi9a": "Я слышал по рации. Отличная реакция! Огнетушители были именно для этого.", "fi8b": "Огнетушителя рядом нет! Ты вызываешь пожарных, и пока они едут, колонка повреждена.", "fi9b": "Могло быть и хуже. Ремонт обойдётся тебе в {x}. Подумай об огнетушителях!", "wd0": "Сигналя, на заправку въезжает белая свадебная машина с лентами, а за ней длинный кортеж.", "wd1": "Привет! Я {groom}, а это {bride}. Мы сегодня женимся, и всем машинам ещё нужно топливо!", "wd2": "Поможешь нам? Праздник начинается через час!", "wd3a": "Поздравляю! Заправлю всех как можно быстрее.", "wd3b": "Простите, сегодня слишком много работы.", "wd4a": "Спасибо! Кого заправят быстро, тот оставит чаевые, а тебе — свадебный торт.", "wd4b": "Ох нет ... тогда поедем к конкурентам.", "wd5": "В почтовом ящике открытка с фото: молодожёны на фоне твоей заправки.", "wd6": "Спасибо, что спас наш главный день! Фото даже напечатали в газете.", "wd7": "{groom} и {bride} заглядывают всей семьёй.", "wd8": "Моя сестра выходит замуж в следующем месяце. Мы всем сказали: заправляться только в {name}!", "c_mia": "{mia}", "r_mia": "фудтрак", "c_rally": "{rally}", "r_rally": "руководитель команды", "c_taxi": "{taxi}", "r_taxi": "владелец таксопарка", "rcRent": "Плата за место фудтрака", "fd0": "Яркий фудтрак заезжает на заправку и встаёт с краю. Из него выпрыгивает девушка в поварском колпаке.", "fd1": "Привет! Я {mia}, у меня лучшая {dish} в округе. Можно поставить мой фудтрак у тебя на площадке?", "fd2": "Я буду платить тебе {x} в день за место. А мои клиенты наверняка будут заправляться у тебя!", "fd3a": "Конечно, становись!", "fd3b": "Лучше не надо, извини.", "fd4a": "Супер! Начну завтра. Тебе понравится запах.", "fd4b": "Жаль. Может, в другой раз!", "fd5": "Вдруг в фудтраке гаснет свет. {mia} бежит к тебе с удлинителем.", "fd6": "Мой генератор сломался! Можно подключиться к твоему электричеству? Иначе вся {dish} остынет.", "fd7a": "Конечно, подключайся. Бесплатно.", "fd7b": "Можно, но электричество за отдельную плату.", "fd8a": "Ты ангел! Расскажу о тебе всем своим клиентам.", "fd8b": "Понимаю ... вот, {x} за электричество.", "fd9": "Вечером над площадкой горят гирлянды. {mia} устроила уличный праздник, и здесь полгорода.", "fd10": "Посмотри! Все пришли ради моей еды, а потом заправляются у тебя. Сегодня будет рекордный день!", "fd11": "Такого оживления здесь не было лет сорок!", "ry0": "На заправку с рёвом влетает раллийная машина с номером 27. За ней останавливается фургон, полный шин.", "ry1": "Привет! {rally}, руководитель команды {team}. На следующей неделе ралли пройдёт прямо мимо твоей заправки.", "ry2": "Нам нужна точка обслуживания для машин. Они жгут много Супер Плюс и щедро дают чаевые, если всё быстро. Ты с нами?", "ry3a": "Конечно, я в деле!", "ry3b": "Для меня это слишком шумно.", "ry4a": "Отлично! Теперь наши тренировочные машины будут часто заезжать.", "ry4b": "Жаль, тогда поедем дальше.", "ry5": "Сегодня день ралли! Зрители стоят вдоль дороги, и раллийные машины одна за другой заезжают на заправку.", "ry6": "Теперь важна каждая секунда! Заправишь быстро — получишь хорошие чаевые.", "ry7": "{rally} заходит на заправку с огромным кубком.", "ry8": "Мы победили! И теперь логотип {name} красуется на нашей машине.", "ry9": "Вот, {x} призовых за лучшую точку обслуживания на всём ралли!", "tx0": "Жёлтое такси останавливается у колонки 1. Мужчина в кепке выходит и изучает табло с ценами.", "tx1": "{taxi}, мне принадлежит таксопарк в городе. Двенадцать машин, которым каждый день нужно топливо.", "tx2": "Дай нам скидку 5 %, и все мои водители будут заправляться только у тебя. Договорились?", "tx3a": "Договорились!", "tx3b": "Скидок у меня нет.", "tx4a": "По рукам! Мои водители приедут с завтрашнего дня.", "tx4b": "Ну и ладно. Конкуренты обрадуются.", "tx5": "{taxi} подходит с рюкзаком. Пассажир забыл его в одном из такси.", "tx6": "Там ноутбук и конверт с деньгами. Можешь подержать у себя, пока за ним не придут?", "tx7a": "Конечно. Сразу позвоню в полицию, чтобы владелица его получила.", "tx7b": "Просто положи за кассу.", "tx8a": "Через час счастливая студентка забирает рюкзак и оставляет {x} в благодарность.", "tx8b": "Вечером владелица забирает рюкзак и тепло благодарит.", "tx9": "{taxi} приходит с тортом. На глазури написано: «Спасибо!»", "tx10": "Мои водители обожают твою заправку. Мы купили три новые машины, и все заправляются здесь!", "c_helga": "{helgaT}", "r_helga": "фермерская лавка по соседству", "c_klaus": "{klausT}", "r_klaus": "ферма за холмом", "c_deniz": "{deniz}", "r_deniz": "автосервис напротив", "c_becker": "{beckerT}", "r_becker": "полиция", "c_vito": "Вито", "r_vito": "незнакомец", "c_sal": "Сал", "r_sal": "незнакомец", "n0": "Не успел ты открыть дверь, как заглянули первые соседи.", "n1": "Здравствуй, молодой человек! Я {helga}, у меня фермерская лавка прямо по соседству. Как хорошо, что {name} снова открыта!", "n2": "Мой совет: открой поскорее маленький магазин. По утрам людям нужен кофе, и никогда не оставляй полки пустыми.", "n3": "Доброе утро! {klaus}, моя ферма за холмом. Мой трактор будет часто у тебя заправляться.", "n4": "Читай газету каждую неделю. Когда горит НПЗ или начинается уборка урожая, дизель дорожает. Тогда можно поднять цены.", "n5": "Привет, я {deniz}, у меня автосервис через дорогу. Здесь все новости разлетаются быстро.", "n6": "Обслуживай людей быстро и держи честные цены. Хорошие отзывы каждый день приводят новых клиентов. А когда станет тяжело, найми заправщика.", "n7": "Спасибо вам, это очень помогает! Заходите на кофе в любое время.", "n8": "Обязательно. Удачи тебе, дорогой!", "nh0": "Пожилая женщина с корзиной яблок приходит из фермерской лавки по соседству.", "nthx": "Спасибо, {helga}! Запомню.", "nk0": "На площадку въезжает тарахтящий трактор. Фермер в соломенной шляпе слезает и приподнимает шляпу в знак приветствия.", "nthx2": "Спасибо за совет, {klaus}!", "nd0": "Из автосервиса напротив подходит парень в рабочем комбинезоне и вытирает руки тряпкой.", "h0": "Чёрная машина снова здесь. Вито и Сал заправляются, ни о чём не спрашивая.", "h1": "Вот и мы. Друзья ведь навещают друг друга.", "h2": "Запиши на наш счёт, ладно? Ах да, мы же не платим.", "h3a": "Так больше продолжаться не может!", "h3b": "(Промолчать)", "h4a": "Спокойно. Скоро поговорим о настоящем деле.", "h4b": "Хороший мальчик.", "p0": "К колонке 1 подъезжает патрульная машина. Полицейский выходит и с улыбкой идёт к тебе.", "p1": "Добрый день! {beckerT}. Хотел представиться, я каждый день патрулирую эту дорогу.", "p2": "Добро пожаловать в наш городок! Дела идут?", "p3": "Есть какие-то проблемы? Странные клиенты, неприятности на кассе?", "p3a": "Нет, пока всё спокойно.", "p3b": "Хорошо, что вы спросили, спасибо!", "p4": "Отлично. Если что-то случится, сразу сообщите мне. Я часто заезжаю заправиться.", "g0": "К колонке 1 подъезжает чёрная машина с тонированными стёклами. Двое мужчин в костюмах выходят и идут прямо к тебе.", "g1": "Хорошая у тебя заправка. Очень хорошая. Я Вито, а это мой друг Сал.", "g2": "Теперь мы будем часто здесь заправляться. А друзья друг другу не платят, понимаешь?", "g3": "Ты ведь зальёшь нам полный бак? Это в твоих же интересах.", "g3a": "Ладно ... только в этот раз.", "g3b": "Нет. Здесь все платят за топливо.", "g4a": "Очень разумно. Ещё увидимся.", "g4b": "Жаль. Очень жаль. Было бы ужасно, если бы здесь что-нибудь сломалось ...", "g5b": "Мы вернёмся.", "g6": "Чёрная машина уезжает с полным баком, не заплатив.", "q0": "Патрульная машина: {beckerT} снова у твоей заправки.", "q1": "Снова здравствуйте! Просто хотел узнать: у вас всё в порядке?", "q2a": "Честно говоря, нет. Двое в костюмах хотели заправиться бесплатно и угрожали мне.", "q2b": "Да, всё хорошо.", "q3a": "Вито и Сал? Мы их давно ищем. Они вымогают деньги за «защиту» по всей округе.", "q4a": "Если они вернутся, тяните время и сразу звоните мне. Мы будем здесь через две минуты.", "q5a": "Так и сделаю. Спасибо!", "q3b": "Хорошо. Моё предложение в силе: если что, звоните.", "r0": "Чёрная машина вернулась. Вито и Сал заходят в магазин, и на этот раз не улыбаются.", "r1": "Вот и мы. Мы тут подумали: теперь наша защита стоит {x} в неделю.", "r2": "Чтобы здесь ничего ... не случилось. Ты понимаешь.", "r3a": "Сейчас принесу деньги из офиса ... (тайком вызвать полицию)", "r3b": "Вот, берите деньги.", "r4a": "В офисе ты тихо набираешь номер: {beckerT}. «Они здесь», — шепчешь ты.", "r5a": "Где деньги? У нас нет целого дня!", "r6a": "Снаружи воют сирены. Две патрульные машины перекрывают выезд.", "r7a": "Полиция! Руки вверх, Вито. Ты тоже, Сал. Игра окончена.", "r8a": "Чёрт ...", "r9a": "Спасибо за смелость. Эти двое здесь больше никого не потревожат. Город назначил награду: {x}.", "r10a": "Я всё видела! Об этом узнают все, теперь к тебе поедет ещё больше людей.", "r11a": "Наконец-то в {name} снова спокойно.", "r4b": "Умное решение. До следующей недели.", "rcReward": "Награды и премии", "rcExt": "Деньги за «защиту»", "nw_gang_h": "На заправке поймали банду вымогателей", "nw_gang_t": "Благодаря смелому владельцу {name} полиция задержала двух давно разыскиваемых вымогателей. {beckerT}: «Без того звонка мы бы их никогда не поймали». Соседи гордятся.", "rv_gang": "Неприветливый владелец. Не рекомендую.", "c_lena": "{lena}", "r_lena": "клиентка", "c_opa": "{opa}", "r_opa": "постоянный клиент", "c_biker": "{biker}", "r_biker": "байкер", "c_tourist": "Луиджи", "r_tourist": "турист из Италии", "c_student": "{student}", "r_student": "студент", "c_mum": "{mum}", "r_mum": "клиентка", "m_flap_0": "Девушка беспомощно стоит у арендованной машины и машет тебе.", "m_flap_1": "Извините ... как открыть лючок бензобака на этой машине? Я ищу уже пять минут.", "m_flap_a": "Просто нажми на лючок. Вот так!", "m_flap_b": "Внизу у водительского сиденья есть маленький рычажок.", "m_flap_c": "Понятия не имею, извини.", "m_flap_a2": "Щёлк! Ой, как неловко. Спасибо, вы чудо! Вот, на кофе.", "m_flap_b2": "Нашла! Кто вообще такое придумывает? Спасибо!", "m_flap_c2": "Отлично ... спрошу тогда в автосервисе напротив.", "m_fuel_0": "Пожилой мужчина в кепке подходит с заправочным пистолетом в руке.", "m_fuel_1": "Внук говорит, что заливать надо дизель. А на крышке бака написано «Супер». Так что же правильно?", "m_fuel_a": "Всегда то, что написано на крышке бака. Значит, Супер!", "m_fuel_b": "Внук знает лучше. Дизель!", "m_fuel_a2": "Хорошо, что спросил! Внуку вечером достанется.", "m_fuel_b2": "Через два часа звонит {deniz}: пришлось эвакуировать машину с дизелем в бензиновом баке. {opa} совсем не в восторге.", "m_air_0": "Мужчина в кожаной куртке подъезжает на пикапе. В кузове мотоцикл со спущенным колесом.", "m_air_1": "Привет! Где тут можно подкачать колесо? Заднее почти спустило.", "m_air_a": "Компрессор сзади слева. Бесплатно.", "m_air_b": "Воздух — за небольшую плату.", "m_air_a2": "Бесплатно? Уважаю! Расскажу своему мотоклубу.", "m_air_b2": "Платить за воздух ... ладно, держи.", "m_castle_0": "Останавливается микроавтобус с туристами. Выходит мужчина в панаме с фотоаппаратом.", "m_castle_1": "Чао! Это дорога к замку? Мой навигатор ... как это ... kaputto.", "m_castle_a": "Два километра прямо, потом налево у фермы, где живёт {klaus}.", "m_castle_b": "Заходите, я нарисую вам дорогу.", "m_castle_a2": "Grazie mille! Вам маленькие чаевые!", "m_castle_b2": "Чудесно! Тогда сначала все выпьем кофе!", "m_myth_0": "Студент с наушниками на шее заправляет крошечную городскую машинку и задумчиво смотрит на колонку.", "m_myth_1": "Скажите: правда, что утром получаешь больше литров, потому что топливо холоднее?", "m_myth_a": "Немного да, но разница крошечная.", "m_myth_b": "Нет, это сказка.", "m_myth_a2": "Ха, значит, мой профессор физики прав. Немного.", "m_myth_b2": "Так и знал! Тогда буду заправляться выспавшись.", "m_dog_0": "Женщина бегает по площадке и снова и снова зовёт: «Печенька! Печенька!»", "m_dog_1": "Вы не видели маленькую коричневую собачку? Её зовут Печенька, она только что выпрыгнула из машины!", "m_dog_a": "Посмотрю за магазином.", "m_dog_b": "Простите, нет.", "m_dog_a2": "За газовыми баллонами сидит Печенька и довольно грызёт крендель.", "m_dog_a3": "Печенька! Спасибо, спасибо! Крендель я, конечно, оплачу, и возьму ещё кофе.", "m_dog_b2": "Ой нет ... буду искать дальше.", "m_dog_b3": "Через десять минут ты слышишь радостный лай. Печенька нашлась.", "m_ev_0": "Женщина на кабриолете заезжает, но не останавливается у колонки.", "m_ev_1": "У вас есть зарядка для электромобилей? Муж очень хочет такой купить.", "m_ev_a": "Пока нет, но я об этом думаю!", "m_ev_b": "Здесь только настоящее топливо.", "m_ev_a2": "Тогда вернусь, когда появится. А сегодня ещё раз залью Супер.", "m_ev_b2": "Довольно старомодно. Ладно, кофе всё равно возьму."},
es:{"you": "Tú", "narr": "", "next": "Siguiente", "c_vlog": "{vlog}", "r_vlog": "vlogger", "c_fire": "{fire}", "r_fire": "bomberos", "c_groom": "{groom}", "r_groom": "novio", "c_bride": "{bride}", "r_bride": "novia", "rcSafety": "Seguridad contra incendios", "rcRepair": "Reparaciones", "vl0": "Llega una autocaravana de colores con una cámara en el techo. Una chica levanta el móvil con un palo de selfie.", "vl1": "¡Qué pasa, gente! ¡Aquí {vlog}, de {chan}! Hoy pruebo las gasolineras de la zona. ¿Puedo grabar en la tuya?", "vl2a": "¡Claro, graba!", "vl2b": "Aquí sin cámaras, por favor.", "vl3a": "¡Genial! ¡A ver lo rápido que repostas!", "vl3b": "Vale, qué pena. ¡Paz!", "vl4": "{vlog} vuelve y te enseña el móvil con una gran sonrisa.", "vl5": "¡Mira! Mi vídeo sobre {name} ya tiene 200.000 visitas. ¡Hoy todo el mundo quiere repostar aquí!", "vl6": "Esta vez {vlog} trae una caja llena de camisetas.", "vl7": "¡Hora del merch! Las camisetas llevan tu logo. ¿Las vendemos juntos? La mitad es para ti.", "vl8a": "¡Claro, a medias!", "vl8b": "Prefiero no vender nada.", "vl9a": "¡Hecho! Las primeras ya han volado. Toma, {x} para ti.", "vl9b": "Sin problema, se las regalo a mis seguidores.", "fi0": "Un camión de bomberos con una escalera en el techo entra en la gasolinera. Baja un hombre con casco rojo.", "fi1": "{fire}, bomberos voluntarios. Esta semana revisamos la seguridad de todas las gasolineras.", "fi2": "No tienes extintores en los surtidores. Por {x} te equipamos por completo. ¿Te apuntas?", "fi3a": "Sí, la seguridad es lo primero.", "fi3b": "Me sale demasiado caro.", "fi4a": "Muy sensato. A partir de ahora también repostaremos siempre aquí.", "fi4b": "Tú sabrás. Esperemos que no pase nada.", "fi5": "Viene a repostar toda la dotación. Los bomberos compran café para todo el parque.", "fi6": "¡Gracias! Sin una gasolinera cerca estaríamos perdidos.", "fi7": "¡De repente sale humo del capó de un coche en el surtidor 2! El conductor salta asustado.", "fi8a": "Coges enseguida el extintor nuevo. Un siseo y el fuego se apaga.", "fi9a": "Lo he oído por la radio. ¡Gran reacción! Para eso estaban los extintores.", "fi8b": "¡No hay ningún extintor a mano! Llamas a los bomberos y, hasta que llegan, el surtidor se daña.", "fi9b": "Podría haber sido peor. La reparación te costará {x}. ¡Piensa en los extintores!", "wd0": "Tocando el claxon, un coche de boda blanco con lazos entra en la gasolinera, seguido de un largo convoy.", "wd1": "¡Hola! Soy {groom} y ella es {bride}. Hoy nos casamos y todos los coches necesitan combustible.", "wd2": "¿Nos ayudas? ¡La fiesta empieza en una hora!", "wd3a": "¡Enhorabuena! Os lleno a todos lo más rápido que pueda.", "wd3b": "Lo siento, hoy hay demasiado lío.", "wd4a": "¡Gracias! Quien reposte rápido dejará propina, y para ti hay tarta de boda.", "wd4b": "Oh, no ... entonces iremos a la competencia.", "wd5": "En el buzón hay una tarjeta con una foto: los recién casados delante de tu gasolinera.", "wd6": "¡Gracias por salvar nuestro gran día! La foto hasta salió en el periódico.", "wd7": "{groom} y {bride} pasan a saludar con toda la familia.", "wd8": "Mi hermana se casa el mes que viene. Se lo hemos dicho a todos: ¡a repostar solo en {name}!", "c_mia": "{mia}", "r_mia": "food truck", "c_rally": "{rally}", "r_rally": "jefe de equipo", "c_taxi": "{taxi}", "r_taxi": "dueño de la empresa de taxis", "rcRent": "Alquiler del food truck", "fd0": "Un food truck de colores entra en la gasolinera y se para a un lado. Salta una chica con gorro de cocinera.", "fd1": "¡Hola! Soy {mia} y vendo los mejores {dish} de la zona. ¿Puedo aparcar mi camión aquí en tu explanada?", "fd2": "Te pago {x} al día por el sitio. ¡Y seguro que mis clientes también repostan contigo!", "fd3a": "¡Claro, ponte ahí!", "fd3b": "Mejor no, lo siento.", "fd4a": "¡Genial! Empiezo mañana. Te va a encantar el olor.", "fd4b": "Qué pena. ¡Quizá otra vez!", "fd5": "De repente el food truck se queda a oscuras. {mia} viene corriendo con un alargador.", "fd6": "¡Se me ha roto el generador! ¿Puedo enchufarme a tu luz? Si no, se me enfrían todos los {dish}.", "fd7a": "Claro, enchufa. Invita la casa.", "fd7b": "Vale, pero la luz se paga aparte.", "fd8a": "¡Eres un ángel! Se lo contaré a todos mis clientes.", "fd8b": "Entiendo ... toma, {x} por la luz.", "fd9": "Por la noche cuelgan guirnaldas de luces sobre la explanada. {mia} ha montado una fiesta en la calle y está medio pueblo.", "fd10": "¡Mira esto! Todos quieren {dish} y luego repostan contigo. ¡Hoy va a ser un día récord!", "fd11": "¡Hace cuarenta años que no había tanto ambiente por aquí!", "ry0": "Un coche de rally con el número 27 entra rugiendo en la gasolinera. Detrás para una furgoneta llena de neumáticos.", "ry1": "¡Hola! {rally}, jefe del {team}. La semana que viene el rally pasa justo por delante de tu gasolinera.", "ry2": "Buscamos un punto de asistencia para nuestros coches. Gastan mucho Súper Plus y dejan buena propina si va rápido. ¿Te apuntas?", "ry3a": "¡Claro, cuenta conmigo!", "ry3b": "Demasiado ruido para mí.", "ry4a": "¡Perfecto! Desde ahora nuestros coches de entrenamiento pasarán a menudo.", "ry4b": "Qué pena, entonces seguiremos de largo.", "ry5": "¡Hoy es día de rally! El público se agolpa en la carretera y un coche de rally tras otro entra a repostar.", "ry6": "¡Ahora cada segundo cuenta! Si repostas rápido, te llevas buena propina.", "ry7": "{rally} llega a la gasolinera con un trofeo enorme.", "ry8": "¡Hemos ganado! Y desde ahora el logo de {name} va en nuestro coche.", "ry9": "¡Toma, {x} de premio por el mejor punto de asistencia de todo el rally!", "tx0": "Un taxi amarillo para en el surtidor 1. Baja un hombre con gorra y estudia el panel de precios.", "tx1": "{taxi}, tengo la empresa de taxis del pueblo. Doce coches que necesitan combustible cada día.", "tx2": "Si nos haces un 5 % de descuento, todos mis taxistas repostarán solo aquí. ¿Trato hecho?", "tx3a": "¡Trato hecho!", "tx3b": "Aquí no hay descuentos.", "tx4a": "¡Choca esa mano! Mis taxistas vienen a partir de mañana.", "tx4b": "Pues nada. La competencia estará encantada.", "tx5": "{taxi} se acerca con una mochila. Un pasajero se la olvidó en uno de sus taxis.", "tx6": "Dentro hay un portátil y un sobre con dinero. ¿Puedes guardarla hasta que alguien venga a buscarla?", "tx7a": "Claro. Llamo ahora mismo a la policía para que la dueña la recupere.", "tx7b": "Déjala detrás de la caja.", "tx8a": "Una hora después, una estudiante aliviada recoge su mochila y deja {x} de recompensa.", "tx8b": "Por la noche la dueña la recoge y te da las gracias de corazón.", "tx9": "{taxi} llega con una tarta. El glaseado dice: «¡Gracias!»", "tx10": "A mis taxistas les encanta tu gasolinera. Hemos comprado tres coches nuevos ¡y todos repostan aquí!", "c_helga": "{helgaT}", "r_helga": "tienda de la granja de al lado", "c_klaus": "{klausT}", "r_klaus": "granja detrás de la colina", "c_deniz": "{deniz}", "r_deniz": "taller de enfrente", "c_becker": "{beckerT}", "r_becker": "policía", "c_vito": "Vito", "r_vito": "desconocido", "c_sal": "Sal", "r_sal": "desconocido", "n0": "Apenas has abierto la puerta y ya llegan los primeros vecinos.", "n1": "¡Hola, joven! Soy {helga}, tengo la tienda de la granja justo al lado. ¡Qué bien que {name} vuelva a estar abierta!", "n2": "Un consejo: abre pronto tu tiendecita. Por la mañana la gente quiere su café, y nunca dejes las estanterías vacías.", "n3": "¡Buenos días! {klaus}, mi granja está detrás de la colina. Mi tractor va a repostar mucho aquí.", "n4": "Lee el periódico cada semana. Cuando arde una refinería o empieza la cosecha, el diésel se encarece. Entonces puedes subir los precios.", "n5": "Hola, soy {deniz}, tengo el taller de enfrente. Aquí todo se sabe enseguida.", "n6": "Atiende rápido y mantén precios justos. Las buenas reseñas te traen más clientes cada día. Y cuando haya demasiado trabajo, contrata a un gasolinero.", "n7": "¡Gracias a todos, me ayuda mucho! Pasad a tomar un café cuando queráis.", "n8": "Lo haremos. ¡Mucha suerte, cariño!", "nh0": "Una señora mayor con una cesta llena de manzanas viene desde la tienda de la granja de al lado.", "nthx": "¡Gracias, {helga}! Lo tendré en cuenta.", "nk0": "Un tractor entra traqueteando en la explanada. Un granjero con sombrero de paja baja y se toca el sombrero para saludar.", "nthx2": "¡Gracias por el consejo, {klaus}!", "nd0": "Un chico con mono de trabajo viene del taller de enfrente limpiándose las manos con un trapo.", "h0": "El coche negro vuelve a estar aquí. Vito y Sal repostan sin preguntar.", "h1": "Aquí estamos otra vez. Los amigos se visitan, ya sabes.", "h2": "Apúntalo en nuestra cuenta, ¿vale? Ah, no, que nosotros no pagamos.", "h3a": "¡Esto no puede seguir así!", "h3b": "(No decir nada)", "h4a": "Tranquilo. Pronto hablaremos de negocios de verdad.", "h4b": "Buen chico.", "p0": "Un coche patrulla para en el surtidor 1. Baja un agente y se acerca sonriendo.", "p1": "¡Buenos días! {beckerT}. Quería presentarme, patrullo esta carretera todos los días.", "p2": "¡Bienvenido a nuestro pueblo! ¿Va bien el negocio?", "p3": "¿Algún problema por aquí? ¿Clientes raros, líos en la caja?", "p3a": "No, de momento todo tranquilo.", "p3b": "¡Bueno saberlo, gracias!", "p4": "Estupendo. Si pasa algo, avíseme enseguida. Vengo a repostar a menudo.", "g0": "Un coche negro con los cristales tintados para en el surtidor 1. Bajan dos hombres trajeados y van directos hacia ti.", "g1": "Bonita gasolinera tienes. Muy bonita. Soy Vito, y este es mi amigo Sal.", "g2": "A partir de ahora repostaremos mucho aquí. Y entre amigos no se paga, ¿entiendes?", "g3": "Nos llenarás el depósito, ¿verdad? Es por tu bien.", "g3a": "Vale ... solo esta vez.", "g3b": "No. Aquí todo el mundo paga su combustible.", "g4a": "Muy sensato. Nos vemos.", "g4b": "Qué pena. De verdad, qué pena. Sería terrible que algo se rompiera por aquí ...", "g5b": "Volveremos.", "g6": "El coche negro se va con el depósito lleno sin pagar.", "q0": "{beckerT} vuelve a parar con su coche patrulla en tu gasolinera.", "q1": "¡Hola otra vez! Solo quería preguntar: ¿todo bien por aquí?", "q2a": "La verdad es que no. Dos hombres trajeados querían repostar gratis y me amenazaron.", "q2b": "Sí, todo bien.", "q3a": "¿Vito y Sal? Llevamos tiempo detrás de ellos. Piden dinero por «protección» en toda la zona.", "q4a": "Si vuelven, entreténgalos y llámeme enseguida. Llegamos en dos minutos.", "q5a": "Lo haré. ¡Gracias!", "q3b": "De acuerdo. Mi oferta sigue en pie: si pasa algo, llámeme.", "r0": "El coche negro ha vuelto. Vito y Sal entran en la tienda, y esta vez no sonríen.", "r1": "Aquí estamos otra vez. Lo hemos pensado: a partir de ahora nuestra protección cuesta {x} a la semana.", "r2": "Para que aquí no ... pase nada. Ya me entiendes.", "r3a": "Voy a por el dinero a la oficina ... (llamar a la policía en secreto)", "r3b": "Tomad, aquí tenéis el dinero.", "r4a": "En la oficina llamas en silencio a {beckerT}. «Están aquí», susurras.", "r5a": "¿Dónde está el dinero? ¡No tenemos todo el día!", "r6a": "Fuera suenan las sirenas. Dos coches patrulla bloquean la salida.", "r7a": "¡Policía! Manos arriba, Vito. Tú también, Sal. Se acabó el juego.", "r8a": "Maldita sea ...", "r9a": "Gracias por su valentía. Estos dos no volverán a molestar a nadie aquí. El ayuntamiento ofrece una recompensa: {x}.", "r10a": "¡Lo he visto todo! Esto se va a saber, ahora vendrá aún más gente.", "r11a": "Por fin vuelve la calma a {name}.", "r4b": "Sabia decisión. Hasta la semana que viene.", "rcReward": "Recompensas y premios", "rcExt": "Dinero de «protección»", "nw_gang_h": "Capturada una banda de extorsionadores en una gasolinera", "nw_gang_t": "Gracias al valiente dueño de {name}, la policía detuvo a dos extorsionadores buscados desde hace tiempo. {beckerT}: «Sin esa llamada nunca los habríamos atrapado». Los vecinos están orgullosos.", "rv_gang": "Dueño antipático. No lo recomiendo.", "c_lena": "{lena}", "r_lena": "clienta", "c_opa": "{opa}", "r_opa": "cliente habitual", "c_biker": "{biker}", "r_biker": "motero", "c_tourist": "Luigi", "r_tourist": "turista italiano", "c_student": "{student}", "r_student": "estudiante", "c_mum": "{mum}", "r_mum": "clienta", "m_flap_0": "Una chica está junto a su coche de alquiler sin saber qué hacer y te hace señas.", "m_flap_1": "Perdona ... ¿cómo se abre la tapa del depósito de este coche? Llevo cinco minutos buscando.", "m_flap_a": "Solo hay que pulsar la tapa. ¡Así!", "m_flap_b": "Hay una palanquita abajo, junto al asiento del conductor.", "m_flap_c": "Ni idea, lo siento.", "m_flap_a2": "¡Clic! Ay, qué vergüenza. ¡Gracias, eres un sol! Toma, para el bote del café.", "m_flap_b2": "¡La encontré! ¿A quién se le ocurre esto? ¡Gracias!", "m_flap_c2": "Genial ... pues preguntaré en el taller de enfrente.", "m_fuel_0": "Un señor mayor con gorra se acerca con la manguera en la mano.", "m_fuel_1": "Mi nieto dice que eche diésel. Pero en la tapa pone «Súper». ¿Qué es lo correcto?", "m_fuel_a": "Siempre lo que pone en la tapa. ¡Súper!", "m_fuel_b": "Su nieto lo sabrá. ¡Diésel!", "m_fuel_a2": "¡Menos mal que pregunté! Esta noche mi nieto me va a oír.", "m_fuel_b2": "Dos horas después llama {deniz}: ha tenido que remolcar un coche con diésel en el depósito de gasolina. {opa} no está nada contento.", "m_air_0": "Un hombre con chaqueta de cuero llega en su pickup. Atrás lleva una moto con una rueda pinchada.", "m_air_1": "¡Buenas! ¿Dónde puedo inflar una rueda? La de atrás está casi en las últimas.", "m_air_a": "El compresor está detrás, a la izquierda. Es gratis.", "m_air_b": "El aire cuesta una pequeña tarifa.", "m_air_a2": "¿Gratis? ¡Respeto! Se lo contaré a mi club de motos.", "m_air_b2": "Pagar por aire ... bueno, toma.", "m_castle_0": "Para un minibús lleno de turistas. Baja un hombre con sombrero y una cámara.", "m_castle_1": "¡Ciao! ¿Es este el camino al castillo? Mi navegador está ... ¿cómo se dice? ... kaputto.", "m_castle_a": "Dos kilómetros todo recto y luego a la izquierda en la granja de {klaus}.", "m_castle_b": "Pase, le dibujo el camino.", "m_castle_a2": "¡Grazie mille! ¡Para usted, una pequeña propina!", "m_castle_b2": "¡Maravilloso! ¡Entonces primero un café para todos!", "m_myth_0": "Un estudiante con cascos al cuello llena su diminuto coche urbano y mira pensativo el surtidor.", "m_myth_1": "Oye, ¿es verdad que por la mañana te dan más litros porque el combustible está más frío?", "m_myth_a": "Un poco sí, pero la diferencia es mínima.", "m_myth_b": "No, eso es un cuento.", "m_myth_a2": "Ja, entonces mi profe de física tiene razón. Un poco.", "m_myth_b2": "¡Lo sabía! Entonces a partir de ahora repostaré bien descansado.", "m_dog_0": "Una mujer cruza corriendo la explanada y grita una y otra vez: «¡Galleta! ¡Galleta!»", "m_dog_1": "¿Has visto un perrito marrón? Se llama Galleta y acaba de saltar del coche.", "m_dog_a": "Miro detrás de la tienda.", "m_dog_b": "Lo siento, no.", "m_dog_a2": "Detrás de las bombonas de gas está Galleta, mordisqueando feliz un pretzel.", "m_dog_a3": "¡Galleta! ¡Gracias, gracias! El pretzel lo pago, claro, y me llevo también un café.", "m_dog_b2": "Ay, no ... seguiré buscando.", "m_dog_b3": "Diez minutos después oyes un ladrido feliz. Galleta ha vuelto.", "m_ev_0": "Una mujer en un descapotable entra, pero no para en ningún surtidor.", "m_ev_1": "¿Tenéis punto de carga para coches eléctricos? Mi marido quiere comprarse uno sí o sí.", "m_ev_a": "Todavía no, ¡pero me lo estoy pensando!", "m_ev_b": "Aquí solo hay combustible de verdad.", "m_ev_a2": "Pues volveré cuando lo tengáis. Hoy echo Súper una vez más.", "m_ev_b2": "Bastante anticuado. Bueno, un café sí me tomo."},
fr:{"you": "Toi", "narr": "", "next": "Suivant", "c_vlog": "{vlog}", "r_vlog": "vlogueuse", "c_fire": "{fire}", "r_fire": "pompiers", "c_groom": "{groom}", "r_groom": "marié", "c_bride": "{bride}", "r_bride": "mariée", "rcSafety": "Sécurité incendie", "rcRepair": "Réparations", "vl0": "Un camping-car aux couleurs vives, une caméra sur le toit, s’arrête. Une jeune femme lève son téléphone sur une perche à selfie.", "vl1": "Salut tout le monde ! Ici {vlog} de {chan} ! Aujourd’hui je teste les stations du coin. Je peux filmer chez toi ?", "vl2a": "Bien sûr, filme !", "vl2b": "Pas de caméras ici, s’il te plaît.", "vl3a": "Génial ! Montre-moi à quelle vitesse tu fais le plein !", "vl3b": "Ok, dommage. Bisous !", "vl4": "{vlog} est de retour et te tend son téléphone avec un grand sourire.", "vl5": "Regarde ! Ma vidéo sur {name} a déjà 200 000 vues. Aujourd’hui, tout le monde veut faire le plein ici !", "vl6": "Cette fois, {vlog} apporte un carton plein de t-shirts.", "vl7": "C’est l’heure du merch ! Ton logo est sur les t-shirts. On les vend ensemble ? La moitié est pour toi.", "vl8a": "Carrément, on partage !", "vl8b": "Je préfère ne rien vendre.", "vl9a": "Marché conclu ! Les premiers sont déjà partis. Tiens, {x} pour toi.", "vl9b": "Pas de souci, je les offrirai à mes abonnés.", "fi0": "Un camion de pompiers avec une échelle sur le toit entre dans la station. Un homme en casque rouge descend.", "fi1": "{fire}, sapeurs-pompiers volontaires. Cette semaine, on contrôle la sécurité de toutes les stations.", "fi2": "Tu n’as pas d’extincteurs aux pompes. Pour {x}, on t’équipe entièrement. Partant ?", "fi3a": "Oui, la sécurité d’abord.", "fi3b": "C’est trop cher pour moi.", "fi4a": "Très raisonnable. Désormais, on fera aussi toujours le plein chez toi.", "fi4b": "Comme tu veux. Espérons qu’il n’arrive rien.", "fi5": "Toute l’équipe de pompiers vient faire le plein. Ils achètent du café pour toute la caserne.", "fi6": "Merci ! Sans une station à proximité, on serait bien embêtés.", "fi7": "Soudain, de la fumée sort du capot d’une voiture à la pompe 2 ! Le conducteur saute dehors, paniqué.", "fi8a": "Tu attrapes aussitôt le nouvel extincteur. Un sifflement, et le feu est éteint.", "fi9a": "Je l’ai entendu à la radio. Belle réaction ! C’est exactement pour ça qu’il y avait des extincteurs.", "fi8b": "Aucun extincteur à portée de main ! Tu appelles les pompiers et, le temps qu’ils arrivent, la pompe est abîmée.", "fi9b": "Ça aurait pu être pire. La réparation va te coûter {x}. Pense aux extincteurs !", "wd0": "En klaxonnant, une voiture de mariage blanche décorée de rubans entre dans la station, suivie d’un long cortège.", "wd1": "Bonjour ! Je suis {groom}, et voici {bride}. On se marie aujourd’hui, et toutes les voitures ont encore besoin d’essence !", "wd2": "Tu peux nous aider ? La fête commence dans une heure !", "wd3a": "Félicitations ! Je remplis tout le monde aussi vite que possible.", "wd3b": "Désolé, il y a trop de monde aujourd’hui.", "wd4a": "Merci ! Ceux qui sont servis vite laisseront un pourboire, et il y a du gâteau de mariage pour toi.", "wd4b": "Oh non ... on ira chez la concurrence alors.", "wd5": "Dans la boîte aux lettres, une carte avec une photo : les jeunes mariés devant ta station.", "wd6": "Merci d’avoir sauvé notre grand jour ! La photo est même parue dans le journal.", "wd7": "{groom} et {bride} passent avec toute la famille.", "wd8": "Ma sœur se marie le mois prochain. On l’a dit à tout le monde : on fait le plein uniquement chez {name} !", "c_mia": "{mia}", "r_mia": "food truck", "c_rally": "{rally}", "r_rally": "chef d’équipe", "c_taxi": "{taxi}", "r_taxi": "patron d’une compagnie de taxis", "rcRent": "Emplacement du food truck", "fd0": "Un food truck coloré entre dans la station et se gare sur le côté. Une jeune femme en toque saute dehors.", "fd1": "Salut ! Je suis {mia} et je fais les meilleures {dish} du coin. Je peux garer mon camion ici, sur ton parking ?", "fd2": "Je te paie {x} par jour pour l’emplacement. Et mes clients feront sûrement le plein chez toi !", "fd3a": "Bien sûr, installe-toi !", "fd3b": "Plutôt pas, désolé.", "fd4a": "Super ! Je commence demain. Tu vas adorer l’odeur.", "fd4b": "Dommage. Une autre fois peut-être !", "fd5": "Soudain, le food truck plonge dans le noir. {mia} accourt avec une rallonge.", "fd6": "Mon groupe électrogène a lâché ! Je peux me brancher sur ton électricité ? Sinon toutes mes {dish} vont refroidir.", "fd7a": "Bien sûr, branche-toi. C’est offert.", "fd7b": "D’accord, mais l’électricité est en plus.", "fd8a": "Tu es un ange ! Je vais en parler à tous mes clients.", "fd8b": "Je comprends ... tiens, {x} pour l’électricité.", "fd9": "Le soir, des guirlandes lumineuses brillent au-dessus du parking. {mia} a organisé une fête de rue et la moitié de la ville est là.", "fd10": "Regarde-moi ça ! Tout le monde veut des {dish}, et ensuite ils font le plein chez toi. Ce sera une journée record !", "fd11": "Ça fait quarante ans qu’il n’y a pas eu autant de monde ici !", "ry0": "Une voiture de rallye portant le numéro 27 entre en rugissant dans la station. Derrière, un fourgon rempli de pneus s’arrête.", "ry1": "Salut ! {rally}, chef de l’{team}. La semaine prochaine, le rallye passe juste devant ta station.", "ry2": "On cherche un point d’assistance pour nos voitures. Elles consomment beaucoup de SP98 et laissent de bons pourboires si ça va vite. Tu en es ?", "ry3a": "Bien sûr, j’en suis !", "ry3b": "Trop bruyant pour moi.", "ry4a": "Parfait ! Désormais, nos voitures d’entraînement passeront souvent.", "ry4b": "Dommage, on continuera notre route alors.", "ry5": "C’est jour de rallye ! Les spectateurs bordent la route et les voitures de rallye entrent l’une après l’autre pour faire le plein.", "ry6": "Chaque seconde compte maintenant ! Fais vite et tu auras un beau pourboire.", "ry7": "{rally} arrive dans la station avec un énorme trophée.", "ry8": "On a gagné ! Et désormais, le logo de {name} est sur notre voiture.", "ry9": "Tiens, {x} de prime pour le meilleur point d’assistance de tout le rallye !", "tx0": "Un taxi jaune s’arrête à la pompe 1. Un homme en casquette en descend et étudie le panneau des prix.", "tx1": "{taxi}, je dirige la compagnie de taxis de la ville. Douze voitures qui doivent faire le plein chaque jour.", "tx2": "Fais-nous 5 % de remise et tous mes chauffeurs feront le plein uniquement chez toi. Marché conclu ?", "tx3a": "Marché conclu !", "tx3b": "Pas de remise chez moi.", "tx4a": "Tope là ! Mes chauffeurs viennent dès demain.", "tx4b": "Tant pis. La concurrence sera ravie.", "tx5": "{taxi} arrive avec un sac à dos. Un passager l’a oublié dans un de ses taxis.", "tx6": "Il y a un ordinateur portable et une enveloppe d’argent dedans. Tu peux le garder jusqu’à ce que quelqu’un vienne le chercher ?", "tx7a": "Bien sûr. J’appelle tout de suite la police pour que la propriétaire le récupère.", "tx7b": "Mets-le juste derrière la caisse.", "tx8a": "Une heure plus tard, une étudiante soulagée récupère son sac et laisse {x} de récompense.", "tx8b": "Le soir, la propriétaire le récupère et te remercie chaleureusement.", "tx9": "{taxi} arrive avec un gâteau. Sur le glaçage, on lit : « Merci ! »", "tx10": "Mes chauffeurs adorent ta station. On a acheté trois nouvelles voitures, et toutes font le plein ici !", "c_helga": "{helgaT}", "r_helga": "magasin de la ferme d’à côté", "c_klaus": "{klausT}", "r_klaus": "ferme derrière la colline", "c_deniz": "{deniz}", "r_deniz": "garage d’en face", "c_becker": "{beckerT}", "r_becker": "police", "c_vito": "Vito", "r_vito": "inconnu", "c_sal": "Sal", "r_sal": "inconnu", "n0": "Tu as à peine ouvert la porte que les premiers voisins passent.", "n1": "Bonjour, jeune homme ! Je suis {helga}, je tiens le magasin de la ferme juste à côté. Quel bonheur que {name} rouvre !", "n2": "Un conseil : ouvre vite ta petite boutique. Le matin, les gens veulent leur café, et ne laisse jamais les rayons vides.", "n3": "Bonjour ! {klaus}, ma ferme est derrière la colline. Mon tracteur viendra souvent faire le plein ici.", "n4": "Lis le journal chaque semaine. Quand une raffinerie brûle ou que la moisson commence, le gazole augmente. C’est là que tu peux monter tes prix.", "n5": "Salut, moi c’est {deniz}, j’ai le garage d’en face. Ici, tout se sait très vite.", "n6": "Sers les gens vite et garde des prix honnêtes. Les bons avis t’amènent plus de clients chaque jour. Et quand il y a trop de travail, embauche un pompiste.", "n7": "Merci à tous, ça m’aide beaucoup ! Passez prendre un café quand vous voulez.", "n8": "Avec plaisir. Bonne chance, mon petit !", "nh0": "Une dame âgée avec un panier de pommes arrive du magasin de la ferme d’à côté.", "nthx": "Merci, {helga} ! Je m’en souviendrai.", "nk0": "Un tracteur entre en pétaradant sur le parking. Un fermier en chapeau de paille descend et soulève son chapeau pour saluer.", "nthx2": "Merci du conseil, {klaus} !", "nd0": "Un jeune homme en bleu de travail arrive du garage d’en face en s’essuyant les mains avec un chiffon.", "h0": "La voiture noire est encore là. Vito et Sal font le plein sans rien demander.", "h1": "Nous revoilà. Les amis se rendent visite, tu sais.", "h2": "Mets ça sur notre ardoise, d’accord ? Ah non, c’est vrai, on ne paie pas.", "h3a": "Ça ne peut pas continuer comme ça !", "h3b": "(Ne rien dire)", "h4a": "Du calme. Bientôt, on parlera de vraies affaires.", "h4b": "Bon garçon.", "p0": "Une voiture de patrouille s’arrête à la pompe 1. Un agent descend et s’approche en souriant.", "p1": "Bonjour ! {beckerT}. Je voulais me présenter, je patrouille sur cette route tous les jours.", "p2": "Bienvenue dans notre petite ville ! Les affaires démarrent bien ?", "p3": "Des problèmes par ici ? Des clients bizarres, des ennuis à la caisse ?", "p3a": "Non, tout est calme pour l’instant.", "p3b": "Bon à savoir, merci !", "p4": "Parfait. S’il se passe quelque chose, prévenez-moi tout de suite. Je viens souvent faire le plein.", "g0": "Une voiture noire aux vitres teintées s’arrête à la pompe 1. Deux hommes en costume en descendent et viennent droit vers toi.", "g1": "Jolie station que tu as là. Vraiment jolie. Moi c’est Vito, et voici mon ami Sal.", "g2": "On va souvent faire le plein ici maintenant. Et entre amis, on ne paie pas, tu comprends ?", "g3": "Tu vas nous faire le plein, n’est-ce pas ? C’est pour ton bien.", "g3a": "Bon ... juste cette fois.", "g3b": "Non. Ici, tout le monde paie son carburant.", "g4a": "Très raisonnable. À bientôt.", "g4b": "Dommage. Vraiment dommage. Ce serait terrible que quelque chose se casse ici ...", "g5b": "On reviendra.", "g6": "La voiture noire repart le plein fait, sans payer.", "q0": "{beckerT} s’arrête de nouveau à ta station avec sa voiture de patrouille.", "q1": "Rebonjour ! Je voulais juste savoir : tout va bien ici ?", "q2a": "Franchement, non. Deux hommes en costume voulaient du carburant gratuit et m’ont menacé.", "q2b": "Oui, tout va bien.", "q3a": "Vito et Sal ? On les cherche depuis un moment. Ils rackettent toute la région.", "q4a": "S’ils reviennent, faites-les patienter et appelez-moi tout de suite. On sera là en deux minutes.", "q5a": "Promis. Merci !", "q3b": "Très bien. Mon offre tient toujours : s’il y a quoi que ce soit, appelez-moi.", "r0": "La voiture noire est revenue. Vito et Sal entrent dans la boutique, et cette fois ils ne sourient pas.", "r1": "Nous revoilà. On a réfléchi : à partir de maintenant, notre protection coûte {x} par semaine.", "r2": "Pour qu’il n’arrive ... rien ici. Tu comprends.", "r3a": "Je vais chercher l’argent au bureau ... (appeler discrètement la police)", "r3b": "Tenez, prenez l’argent.", "r4a": "Au bureau, tu appelles discrètement {beckerT}. « Ils sont là », chuchotes-tu.", "r5a": "Il est où, l’argent ? On n’a pas toute la journée !", "r6a": "Dehors, les sirènes hurlent. Deux voitures de patrouille bloquent la sortie.", "r7a": "Police ! Les mains en l’air, Vito. Toi aussi, Sal. C’est fini.", "r8a": "Bon sang ...", "r9a": "Merci pour votre courage. Ces deux-là n’embêteront plus personne ici. La ville offre une récompense : {x}.", "r10a": "J’ai tout vu ! Ça va se savoir, encore plus de monde va venir chez toi.", "r11a": "Enfin, le calme revient chez {name}.", "r4b": "Sage décision. À la semaine prochaine.", "rcReward": "Récompenses et primes", "rcExt": "Racket", "nw_gang_h": "Un gang de racketteurs arrêté dans une station-service", "nw_gang_t": "Grâce au courageux gérant de {name}, la police a arrêté deux racketteurs recherchés depuis longtemps. {beckerT} : « Sans cet appel, nous ne les aurions jamais attrapés. » Les voisins sont fiers.", "rv_gang": "Gérant désagréable. Je ne recommande pas.", "c_lena": "{lena}", "r_lena": "cliente", "c_opa": "{opa}", "r_opa": "habitué", "c_biker": "{biker}", "r_biker": "motard", "c_tourist": "Luigi", "r_tourist": "touriste italien", "c_student": "{student}", "r_student": "étudiant", "c_mum": "{mum}", "r_mum": "cliente", "m_flap_0": "Une jeune femme reste désemparée à côté de sa voiture de location et te fait signe.", "m_flap_1": "Excusez-moi ... comment on ouvre la trappe à carburant de cette voiture ? Je cherche depuis cinq minutes.", "m_flap_a": "Il suffit d’appuyer sur la trappe. Comme ça !", "m_flap_b": "Il y a un petit levier en bas, près du siège conducteur.", "m_flap_c": "Aucune idée, désolé.", "m_flap_a2": "Clic ! Oh, quelle honte. Merci, vous êtes un amour ! Tenez, pour la caisse à café.", "m_flap_b2": "Trouvé ! Qui invente des trucs pareils ? Merci !", "m_flap_c2": "Super ... je vais demander au garage d’en face alors.", "m_fuel_0": "Un monsieur âgé en casquette arrive, le pistolet à la main.", "m_fuel_1": "Mon petit-fils dit qu’il faut mettre du gazole. Mais sur le bouchon, c’est écrit « SP95 ». Qu’est-ce qui est juste ?", "m_fuel_a": "Toujours ce qui est écrit sur le bouchon. Donc du SP95 !", "m_fuel_b": "Votre petit-fils doit savoir. Du gazole !", "m_fuel_a2": "Heureusement que j’ai demandé ! Ce garnement va m’entendre ce soir.", "m_fuel_b2": "Deux heures plus tard, {deniz} appelle : il a dû remorquer une voiture avec du gazole dans un réservoir à essence. {opa} n’est pas content du tout.", "m_air_0": "Un homme en blouson de cuir arrive avec son pick-up. À l’arrière, une moto avec un pneu à plat.", "m_air_1": "Salut ! Où est-ce que je peux gonfler un pneu ? L’arrière est presque à plat.", "m_air_a": "Le compresseur est derrière, à gauche. C’est gratuit.", "m_air_b": "L’air est payant, un petit montant.", "m_air_a2": "Gratuit ? Respect ! J’en parlerai à mon club de motards.", "m_air_b2": "Payer pour de l’air ... bon, tiens.", "m_castle_0": "Un minibus plein de touristes s’arrête. Un homme avec un chapeau de soleil et un appareil photo descend.", "m_castle_1": "Ciao ! C’est la route du château ? Mon GPS est ... comment on dit ... kaputto.", "m_castle_a": "Deux kilomètres tout droit, puis à gauche à la ferme de {klaus}.", "m_castle_b": "Entrez, je vous dessine le chemin.", "m_castle_a2": "Grazie mille ! Pour vous, un petit pourboire !", "m_castle_b2": "Merveilleux ! Alors d’abord un café pour tout le monde !", "m_myth_0": "Un étudiant, un casque autour du cou, fait le plein de sa minuscule citadine et regarde la pompe d’un air pensif.", "m_myth_1": "Dites-moi : c’est vrai qu’on a plus de litres le matin parce que le carburant est plus froid ?", "m_myth_a": "Un peu, mais la différence est minuscule.", "m_myth_b": "Non, c’est une légende.", "m_myth_a2": "Ha, donc mon prof de physique a raison. Un peu.", "m_myth_b2": "Je le savais ! Je ferai le plein bien reposé désormais.", "m_dog_0": "Une femme traverse le parking en courant et crie sans arrêt : « Biscuit ! Biscuit ! »", "m_dog_1": "Vous avez vu un petit chien marron ? Il s’appelle Biscuit et il vient de sauter de la voiture !", "m_dog_a": "Je regarde derrière la boutique.", "m_dog_b": "Désolé, non.", "m_dog_a2": "Derrière les bouteilles de gaz, Biscuit est assis et mâchouille joyeusement un bretzel.", "m_dog_a3": "Biscuit ! Merci, merci ! Je paie le bretzel bien sûr, et je prends aussi un café.", "m_dog_b2": "Oh non ... je continue à chercher.", "m_dog_b3": "Dix minutes plus tard, tu entends un aboiement joyeux. Biscuit est de retour.", "m_ev_0": "Une femme en cabriolet entre mais ne s’arrête à aucune pompe.", "m_ev_1": "Vous avez une borne de recharge pour voitures électriques ? Mon mari veut absolument en acheter une.", "m_ev_a": "Pas encore, mais j’y réfléchis !", "m_ev_b": "Ici, il n’y a que du vrai carburant.", "m_ev_a2": "Alors je reviendrai quand ce sera prêt. Aujourd’hui, je prends encore du SP95.", "m_ev_b2": "Plutôt vieux jeu. Bon, je prends quand même un café."},
zh:{"you": "你", "narr": "", "next": "继续", "c_vlog": "{vlog}", "r_vlog": "博主", "c_fire": "{fire}", "r_fire": "消防队", "c_groom": "{groom}", "r_groom": "新郎", "c_bride": "{bride}", "r_bride": "新娘", "rcSafety": "消防安全", "rcRepair": "维修", "vl0": "一辆五颜六色、车顶装着摄像机的房车开了进来。一个年轻女孩举着自拍杆上的手机。", "vl1": "大家好！我是 {chan} 的 {vlog}！今天我来测评附近的加油站。可以在你这儿拍吗？", "vl2a": "当然，拍吧！", "vl2b": "这里请不要拍摄。", "vl3a": "太好了！让我看看你加油有多快！", "vl3b": "好吧，可惜。拜拜！", "vl4": "{vlog} 又来了，笑着把手机递给你。", "vl5": "你看！我拍 {name} 的视频已经有 20 万播放了。今天大家都想来这儿加油！", "vl6": "这次 {vlog} 带来了一箱 T 恤。", "vl7": "周边时间！T 恤上印着你的标志。我们一起卖吧？一半归你。", "vl8a": "好啊，五五分！", "vl8b": "我还是不卖东西了。", "vl9a": "成交！第一批已经卖光了。给你 {x}。", "vl9b": "没关系，我送给粉丝们。", "fi0": "一辆车顶带云梯的消防车开进加油站。一个戴红色头盔的男人下了车。", "fi1": "我是{fire}，志愿消防队。这周我们检查所有加油站的安全。", "fi2": "你的加油机旁边没有灭火器。花 {x}，我们帮你全部配齐。要吗？", "fi3a": "要，安全第一。", "fi3b": "对我来说太贵了。", "fi4a": "很明智。以后我们也都来你这儿加油。", "fi4b": "随你吧。希望不会出事。", "fi5": "整个消防队都来加油了。消防员们给整个消防站买了咖啡。", "fi6": "谢谢！附近要是没有加油站，我们就麻烦了。", "fi7": "突然，2 号加油机旁一辆车的引擎盖下冒出浓烟！司机惊慌地跳了出来。", "fi8a": "你立刻抓起新灭火器。嘶的一声，火灭了。", "fi9a": "我在对讲机里听到了。反应真快！灭火器就是为这个准备的。", "fi8b": "手边没有灭火器！你打电话叫消防队，等他们赶到时加油机已经损坏了。", "fi9b": "本来可能更糟。维修要花你 {x}。考虑一下灭火器吧！", "wd0": "一辆系着彩带的白色婚车按着喇叭开进加油站，后面跟着长长的车队。", "wd1": "你好！我是 {groom}，这是 {bride}。我们今天结婚，所有的车都还没加油！", "wd2": "能帮帮我们吗？婚礼一个小时后开始！", "wd3a": "恭喜恭喜！我尽快给大家加满。", "wd3b": "抱歉，今天太忙了。", "wd4a": "谢谢！加得快的会给小费，还有喜糖蛋糕给你。", "wd4b": "哎呀……那我们只好去别家了。", "wd5": "信箱里有一张带照片的卡片：新婚夫妇站在你的加油站前。", "wd6": "谢谢你拯救了我们的大日子！这张照片还上了报纸。", "wd7": "{groom} 和 {bride} 带着全家来看你了。", "wd8": "我妹妹下个月结婚。我们跟所有人都说了：加油只去 {name}！", "c_mia": "{mia}", "r_mia": "餐车", "c_rally": "{rally}", "r_rally": "车队经理", "c_taxi": "{taxi}", "r_taxi": "出租车公司老板", "rcRent": "餐车摊位费", "fd0": "一辆色彩鲜艳的餐车开进加油站停在一边。一个戴厨师帽的年轻女孩跳了下来。", "fd1": "你好！我是 {mia}，我做的{dish}是这一带最好吃的。可以把我的餐车停在你这儿吗？", "fd2": "我每天付你 {x} 摊位费。我的顾客肯定也会在你这儿加油！", "fd3a": "当然，停吧！", "fd3b": "还是算了，抱歉。", "fd4a": "太好了！我明天开张。你会爱上这个香味的。", "fd4b": "可惜。下次吧！", "fd5": "餐车突然一片漆黑。{mia} 拿着接线板跑了过来。", "fd6": "我的发电机坏了！能接你的电吗？不然{dish}全凉了。", "fd7a": "当然，插上吧。不收钱。", "fd7b": "可以，不过电费另算。", "fd8a": "你真是天使！我会告诉所有顾客。", "fd8b": "明白……给你 {x} 电费。", "fd9": "晚上，加油站上空挂满了彩灯。{mia} 办了一场街头派对，半个镇子的人都来了。", "fd10": "你看！大家都想吃{dish}，吃完再到你这儿加油。今天一定是创纪录的一天！", "fd11": "这里四十年没这么热闹过了！", "ry0": "一辆 27 号拉力赛车轰鸣着冲进加油站。后面停下一辆装满轮胎的货车。", "ry1": "嗨！我是{team}的车队经理 {rally}。下周拉力赛就从你的加油站门前经过。", "ry2": "我们需要一个给赛车补给的服务点。它们很费高标号汽油，加得快就会给不少小费。你愿意加入吗？", "ry3a": "当然，算我一个！", "ry3b": "对我来说太吵了。", "ry4a": "太好了！以后我们的训练车会经常来。", "ry4b": "可惜，那我们就继续往前开了。", "ry5": "今天是拉力赛日！观众挤满了路边，赛车一辆接一辆地进来加油。", "ry6": "现在每一秒都很重要！加得快就有丰厚的小费。", "ry7": "{rally} 捧着一个巨大的奖杯走进加油站。", "ry8": "我们赢了！从现在起，{name} 的标志就印在我们的赛车上。", "ry9": "这是 {x} 奖金，奖励整场拉力赛最好的服务点！", "tx0": "一辆黄色出租车停在 1 号加油机旁。一个戴鸭舌帽的男人下车，仔细看着价格牌。", "tx1": "我是 {taxi}，城里的出租车公司是我的。十二辆车每天都要加油。", "tx2": "给我们打九五折，我所有的司机就只在你这儿加油。成交吗？", "tx3a": "成交！", "tx3b": "我这里不打折。", "tx4a": "一言为定！我的司机明天就来。", "tx4b": "那就算了。对手会很高兴的。", "tx5": "{taxi} 拿着一个背包过来。有位乘客把它落在了出租车里。", "tx6": "里面有一台笔记本电脑和一个装钱的信封。能先放在你这儿，等失主来取吗？", "tx7a": "当然。我马上报警，让失主拿回去。", "tx7b": "放在收银台后面就行。", "tx8a": "一小时后，一位松了口气的女学生来取回背包，还留下 {x} 作为酬谢。", "tx8b": "晚上失主来取走了背包，真诚地向你道谢。", "tx9": "{taxi} 拿着一个蛋糕来了。糖霜上写着：“谢谢！”", "tx10": "我的司机们都爱你的加油站。我们又买了三辆新车，都在这儿加油！", "c_helga": "{helgaT}", "r_helga": "隔壁农场小店", "c_klaus": "{klausT}", "r_klaus": "山后的农场", "c_deniz": "{deniz}", "r_deniz": "对面的修车厂", "c_becker": "{beckerT}", "r_becker": "警察", "c_vito": "维托", "r_vito": "陌生人", "c_sal": "萨尔", "r_sal": "陌生人", "n0": "你刚打开门，第一批邻居就来了。", "n1": "你好呀，年轻人！我是{helga}，隔壁的农场小店是我的。{name} 又开张了，真好！", "n2": "给你个建议：尽快开个小店。早上大家都想喝咖啡，而且千万别让货架空着。", "n3": "早上好！我是{klaus}，我的农场在山后面。我的拖拉机会经常来这儿加油。", "n4": "每周都要看报纸。炼油厂着火或者开始秋收的时候，柴油就会涨价。那时你就可以提价。", "n5": "嘿，我是{deniz}，对面的修车厂是我的。这里什么消息都传得很快。", "n6": "服务要快，价格要公道。好评每天都会带来更多顾客。忙不过来的时候，就雇个加油员。", "n7": "谢谢大家，太有帮助了！随时来喝杯咖啡。", "n8": "一定。祝你好运，孩子！", "nh0": "一位挎着满篮苹果的老太太从隔壁的农场小店走了过来。", "nthx": "谢谢您，{helga}！我记住了。", "nk0": "一辆拖拉机突突地开上加油站。一位戴草帽的农夫下车，抬了抬帽子打招呼。", "nthx2": "谢谢你的建议，{klaus}！", "nd0": "一个穿工装的年轻人从对面的修车厂走过来，一边用抹布擦手。", "h0": "那辆黑车又来了。维托和萨尔招呼都不打就加满了油。", "h1": "我们又来了。朋友嘛，总要常来往。", "h2": "记在我们账上，好吗？哦对，我们不付钱。", "h3a": "不能再这样下去了！", "h3b": "（什么也不说）", "h4a": "别激动。很快我们就会谈一笔真正的生意。", "h4b": "真乖。", "p0": "一辆巡逻车停在 1 号加油机旁。一位警官下车，笑着走过来。", "p1": "你好！我是{beckerT}。想来认识一下，我每天都在这条路上巡逻。", "p2": "欢迎来到我们小镇！生意好起来了吗？", "p3": "这附近有什么问题吗？奇怪的顾客，收银台有麻烦？", "p3a": "没有，到目前为止都很平静。", "p3b": "谢谢，知道了！", "p4": "很好。如果出了什么事，马上告诉我。我经常来加油。", "g0": "一辆车窗贴着深色膜的黑车停在 1 号加油机旁。两个穿西装的男人下车，径直朝你走来。", "g1": "你这加油站不错。真不错。我叫维托，这是我朋友萨尔。", "g2": "以后我们会常来加油。朋友之间不用付钱，懂吗？", "g3": "你会帮我们把油加满的，对吧？这是为你好。", "g3a": "好吧……就这一次。", "g3b": "不行。在这儿谁都得付油钱。", "g4a": "很明智。回头见。", "g4b": "可惜。真可惜。要是这里有什么东西坏了，那可就糟了……", "g5b": "我们还会回来的。", "g6": "黑车加满油，没付钱就开走了。", "q0": "{beckerT}的巡逻车又停在了你的加油站。", "q1": "又见面了！我就是来问问：你这儿一切都好吗？", "q2a": "说实话，不好。两个穿西装的人想白加油，还威胁我。", "q2b": "嗯，一切都好。", "q3a": "维托和萨尔？我们找他们很久了。他们在这一带到处收保护费。", "q4a": "他们要是再来，就拖住他们，马上给我打电话。我们两分钟就到。", "q5a": "好的。谢谢！", "q3b": "那好吧。我的话一直有效：有事就给我打电话。", "r0": "黑车又回来了。维托和萨尔走进店里，这次他们没有笑。", "r1": "我们又来了。我们想过了：从现在起，我们的保护费每周 {x}。", "r2": "免得这里……出什么事。你明白的。", "r3a": "我去办公室拿钱……（偷偷报警）", "r3b": "给，钱拿去吧。", "r4a": "在办公室里，你悄悄打给{beckerT}。“他们来了。”你低声说。", "r5a": "钱呢？我们可没一整天的时间！", "r6a": "外面警笛大作。两辆巡逻车堵住了出口。", "r7a": "警察！举起手来，维托。萨尔，你也是。游戏结束了。", "r8a": "该死……", "r9a": "感谢你的勇气。这两个人再也不会来骚扰这里的任何人了。镇上发了一笔奖金：{x}。", "r10a": "我全都看见了！这事会传开的，以后会有更多人来你这儿。", "r11a": "{name} 终于恢复了平静。", "r4b": "聪明的选择。下周见。", "rcReward": "奖励和奖金", "rcExt": "保护费", "nw_gang_h": "加油站抓获收保护费团伙", "nw_gang_t": "多亏 {name} 勇敢的店主，警方逮捕了两名通缉已久的勒索犯。{beckerT}说：“没有那通电话，我们永远抓不到他们。”邻居们都很自豪。", "rv_gang": "老板态度很差，不推荐。", "c_lena": "{lena}", "r_lena": "顾客", "c_opa": "{opa}", "r_opa": "老顾客", "c_biker": "{biker}", "r_biker": "摩托车手", "c_tourist": "路易吉", "r_tourist": "意大利游客", "c_student": "{student}", "r_student": "学生", "c_mum": "{mum}", "r_mum": "顾客", "m_flap_0": "一位年轻女士无助地站在她的租车旁，向你招手。", "m_flap_1": "打扰一下……这辆车的油箱盖怎么开？我找了五分钟了。", "m_flap_a": "直接按一下油箱盖就行。就这样！", "m_flap_b": "驾驶座下面有个小拉杆。", "m_flap_c": "不知道，抱歉。", "m_flap_a2": "咔嗒！哎呀，好尴尬。谢谢你，你真好！这个给你买咖啡。", "m_flap_b2": "找到了！谁会这么设计啊？谢谢！", "m_flap_c2": "好吧……那我去对面修车厂问问。", "m_fuel_0": "一位戴鸭舌帽的老先生手里拿着油枪走过来。", "m_fuel_1": "我孙子说要加柴油。可油箱盖上写的是“汽油”。到底哪个对？", "m_fuel_a": "永远按油箱盖上写的加。所以是汽油！", "m_fuel_b": "您孙子肯定知道。柴油！", "m_fuel_a2": "幸好我问了！今晚得好好说说那小子。", "m_fuel_b2": "两个小时后{deniz}打来电话：他拖走了一辆汽油车，油箱里加的是柴油。{opa}一点都不高兴。", "m_air_0": "一个穿皮夹克的男人开着皮卡来了。车斗里放着一辆后胎瘪了的摩托车。", "m_air_1": "嘿！这附近哪里能给轮胎打气？后胎快没气了。", "m_air_a": "打气机在后面左边。免费的。", "m_air_b": "打气要收一点小费用。", "m_air_a2": "免费？佩服！我要告诉我的摩托车俱乐部。", "m_air_b2": "打气还要钱……好吧，给你。", "m_castle_0": "一辆满载游客的小巴停下。一个戴遮阳帽、拿着相机的男人下了车。", "m_castle_1": "Ciao！这是去城堡的路吗？我的导航……怎么说……坏掉了。", "m_castle_a": "直走两公里，然后在{klaus}的农场那里左转。", "m_castle_b": "先进来吧，我给您画张路线图。", "m_castle_a2": "Grazie mille！这点小费给您！", "m_castle_b2": "太好了！那我们先每人来杯咖啡！", "m_myth_0": "一个脖子上挂着耳机的学生给他的迷你小车加油，若有所思地看着加油机。", "m_myth_1": "请问：早上加油真的能多加几升吗？因为油比较凉？", "m_myth_a": "有一点，但差别非常小。", "m_myth_b": "不，那是传说。", "m_myth_a2": "哈，原来我的物理教授说得对。有一点点。", "m_myth_b2": "我就知道！那以后我睡饱了再来加油。", "m_dog_0": "一位女士在加油站里跑来跑去，一遍又一遍地喊：“饼干！饼干！”", "m_dog_1": "您看到一只棕色的小狗吗？它叫饼干，刚才从车里跳出去了！", "m_dog_a": "我去店后面看看。", "m_dog_b": "抱歉，没看到。", "m_dog_a2": "在煤气罐后面，饼干正开心地啃着一个椒盐卷饼。", "m_dog_a3": "饼干！谢谢，谢谢！卷饼的钱我当然付，再来一杯咖啡。", "m_dog_b2": "哦不……我再找找。", "m_dog_b3": "十分钟后你听到一声欢快的狗叫。饼干回来了。", "m_ev_0": "一位开敞篷车的女士开了进来，但没有停在加油机旁。", "m_ev_1": "你们这儿有电动车充电桩吗？我老公特别想买一辆。", "m_ev_a": "还没有，不过我正在考虑！", "m_ev_b": "这里只有真正的燃油。", "m_ev_a2": "那等有了我再来。今天我再加一次汽油。", "m_ev_b2": "真够老派的。好吧，我还是来杯咖啡。"},
ja:{"you": "あなた", "narr": "", "next": "次へ", "c_vlog": "{vlog}", "r_vlog": "配信者", "c_fire": "{fire}", "r_fire": "消防団", "c_groom": "{groom}", "r_groom": "新郎", "c_bride": "{bride}", "r_bride": "新婦", "rcSafety": "防火設備", "rcRepair": "修理", "vl0": "屋根にカメラを積んだカラフルなキャンピングカーが入ってきた。若い女性が自撮り棒にスマホをつけている。", "vl1": "みなさんこんにちは！{chan} の {vlog} です！今日はこのあたりのスタンドをレビューします。ここで撮影してもいいですか？", "vl2a": "もちろん、どうぞ！", "vl2b": "ここでの撮影はご遠慮ください。", "vl3a": "やった！給油がどれだけ速いか見せてください！", "vl3b": "そっか、残念。バイバイ！", "vl4": "{vlog} がまたやってきて、にこにこしながらスマホを見せてくる。", "vl5": "見て！{name} の動画がもう20万回再生！今日はみんなここで給油したがってるよ！", "vl6": "今回 {vlog} はTシャツの箱を持ってきた。", "vl7": "グッズの時間！あなたのロゴ入りTシャツ。一緒に売らない？半分はあなたの分。", "vl8a": "いいね、半分ずつ！", "vl8b": "物販はやめておくよ。", "vl9a": "決まり！最初の分はもう完売。はい、{x}。", "vl9b": "大丈夫、ファンにプレゼントするね。", "fi0": "はしごを積んだ消防車がスタンドに入ってきた。赤いヘルメットの男性が降りてくる。", "fi1": "{fire}です、消防団の。今週はすべてのスタンドの防火点検をしています。", "fi2": "給油機のそばに消火器がありませんね。{x} で全部そろえますよ。どうします？", "fi3a": "お願いします。安全第一。", "fi3b": "うちには高すぎます。", "fi4a": "賢明です。これからは私たちもここで給油しますよ。", "fi4b": "お好きに。何も起きないといいですね。", "fi5": "消防団全員が給油に来た。隊員たちは署のみんなにコーヒーを買っていく。", "fi6": "ありがとう！近くにスタンドがなかったら大変でしたよ。", "fi7": "突然、2番給油機の車のボンネットから煙が上がった！ドライバーが慌てて飛び出す。", "fi8a": "すぐに新しい消火器をつかむ。シューッ、火は消えた。", "fi9a": "無線で聞きましたよ。素晴らしい対応！消火器はこのためにあるんです。", "fi8b": "消火器がない！消防を呼ぶが、到着したときには給油機が壊れていた。", "fi9b": "もっとひどくなるところでした。修理に {x} かかります。消火器、考えてくださいね！", "wd0": "リボンで飾られた白い車がクラクションを鳴らしながら入ってきた。後ろには長い車列が続く。", "wd1": "こんにちは！{groom} です、こちらは {bride}。今日結婚するんですが、どの車もガソリンが空っぽで！", "wd2": "助けてもらえませんか？式は1時間後なんです！", "wd3a": "おめでとう！すぐにみんな満タンにします。", "wd3b": "ごめんなさい、今日は忙しすぎて。", "wd4a": "ありがとう！速く入れてくれたらチップと、ウェディングケーキも一切れ！", "wd4b": "ああ…じゃあ他を探します。", "wd5": "郵便受けに写真付きのカードが入っていた。新郎新婦があなたのスタンドの前で笑っている。", "wd6": "大切な日を救ってくれてありがとう！この写真は新聞にも載りました。", "wd7": "{groom} と {bride} が家族みんなで遊びに来た。", "wd8": "来月は妹の結婚式なんです。みんなに言っておきました：給油は {name} だけ！", "c_mia": "{mia}", "r_mia": "キッチンカー", "c_rally": "{rally}", "r_rally": "チームマネージャー", "c_taxi": "{taxi}", "r_taxi": "タクシー会社の社長", "rcRent": "キッチンカーの場所代", "fd0": "カラフルなキッチンカーがスタンドに入ってきて端に停まった。コック帽の若い女性が飛び降りる。", "fd1": "こんにちは！{mia} です。私の{dish}はこのあたりで一番おいしいんです。ここにキッチンカーを停めてもいいですか？", "fd2": "場所代として毎日 {x} 払います。私のお客さんもきっとここで給油しますよ！", "fd3a": "もちろん、どうぞ！", "fd3b": "ごめん、やめておくよ。", "fd4a": "やった！明日オープンします。この香り、きっと気に入りますよ。", "fd4b": "残念。またいつか！", "fd5": "突然キッチンカーが真っ暗に。{mia} が延長コードを持って走ってくる。", "fd6": "発電機が壊れちゃった！電気を分けてもらえますか？じゃないと{dish}が冷めちゃう。", "fd7a": "もちろん、つないで。お代はいらないよ。", "fd7b": "いいよ、でも電気代はもらうね。", "fd8a": "天使！お客さんみんなに話しますね。", "fd8b": "わかりました…電気代の {x} です。", "fd9": "夜、スタンドの上に色とりどりの電球が灯る。{mia} がストリートパーティーを開き、町の半分が集まった。", "fd10": "見て！みんな{dish}を食べてから、ここで給油していくの。今日は絶対に記録的な日になるよ！", "fd11": "ここがこんなににぎわうのは40年ぶりだよ！", "ry0": "27番のラリーカーが轟音とともにスタンドに入ってきた。後ろにはタイヤを積んだバンが停まる。", "ry1": "どうも！{team} のチームマネージャー、{rally} です。来週、ラリーがこのスタンドの前を通ります。", "ry2": "マシンの給油ポイントが必要なんです。ハイオクをたくさん使うし、速ければチップもはずみます。参加しませんか？", "ry3a": "もちろん、参加します！", "ry3b": "うちにはうるさすぎます。", "ry4a": "最高！これからは練習車もよく来ますよ。", "ry4b": "残念、じゃあ先へ行きます。", "ry5": "ラリー当日！沿道は観客でいっぱい、マシンが次々と給油に入ってくる。", "ry6": "一秒一秒が勝負！速く入れればたっぷりチップがもらえるよ。", "ry7": "{rally} が巨大なトロフィーを抱えてスタンドに入ってきた。", "ry8": "優勝しました！これからは {name} のロゴがうちのマシンに入ります。", "ry9": "ラリー全体で最高の給油ポイントに、賞金 {x} です！", "tx0": "黄色いタクシーが1番給油機に停まった。帽子の男性が降りて、価格看板をじっと見る。", "tx1": "{taxi} です。町のタクシー会社をやっています。12台が毎日給油するんですよ。", "tx2": "5% 割引してくれたら、うちのドライバーは全員ここでしか給油しません。どうです？", "tx3a": "決まり！", "tx3b": "うちは割引しません。", "tx4a": "約束ですよ！明日からドライバーが来ます。", "tx4b": "じゃあやめておきます。ライバルが喜ぶでしょうね。", "tx5": "{taxi} がリュックを持ってやってきた。お客さんがタクシーに忘れていったらしい。", "tx6": "ノートパソコンと、お金の入った封筒が入ってます。持ち主が取りに来るまで預かってもらえますか？", "tx7a": "もちろん。すぐ警察に知らせて、持ち主に返してもらおう。", "tx7b": "レジの後ろに置いておいて。", "tx8a": "1時間後、ほっとした様子の学生がリュックを取りに来て、お礼に {x} を置いていった。", "tx8b": "夕方、持ち主がリュックを受け取り、心からお礼を言った。", "tx9": "{taxi} がケーキを持ってきた。アイシングには「ありがとう！」の文字。", "tx10": "うちのドライバーはみんなこのスタンドが大好き。新しい車を3台買ったけど、全部ここで給油します！", "c_helga": "{helgaT}", "r_helga": "隣の直売所", "c_klaus": "{klausT}", "r_klaus": "丘の向こうの農家", "c_deniz": "{deniz}", "r_deniz": "向かいの整備工場", "c_becker": "{beckerT}", "r_becker": "警察", "c_vito": "ヴィトー", "r_vito": "見知らぬ男", "c_sal": "サル", "r_sal": "見知らぬ男", "n0": "ドアを開けたとたん、最初のご近所さんがやってきた。", "n1": "あらまあ、若い人！{helga}だよ。隣の直売所をやってるの。{name} がまた開いて本当にうれしいねえ。", "n2": "ひとつアドバイス。早くショップを開きなさい。朝はみんなコーヒーが欲しいし、棚は絶対に空けちゃだめよ。", "n3": "おはよう！{klaus}だ。丘の向こうで農家をやってる。うちのトラクターもよくここで給油するよ。", "n4": "新聞は毎週読むことだ。製油所が燃えたり収穫が始まったりすると軽油が上がる。そのときは値上げしていい。", "n5": "どうも、{deniz}です。向かいの整備工場をやってます。ここじゃ噂はすぐ広まりますよ。", "n6": "サービスは速く、価格は適正に。良いレビューで毎日お客さんが増えます。手が回らなくなったら給油係を雇うといい。", "n7": "みなさん、ありがとう。すごく助かります！いつでもコーヒーを飲みに来てください。", "n8": "もちろん。がんばってね！", "nh0": "隣の直売所から、リンゴのかごを持ったおばあさんがやってきた。", "nthx": "ありがとうございます、{helga}！覚えておきます。", "nk0": "トラクターがスタンドにガタガタ入ってきた。麦わら帽子の農家さんが降りて、帽子を軽く上げる。", "nthx2": "アドバイスありがとう、{klaus}！", "nd0": "作業着の若者が、布で手を拭きながら向かいの整備工場から歩いてくる。", "h0": "またあの黒い車だ。ヴィトーとサルはあいさつもせず満タンにする。", "h1": "また来たぜ。友達だからな、たまには顔を出さないと。", "h2": "ツケにしといてくれ。ああ、払わないけどな。", "h3a": "こんなことは続けられない！", "h3b": "（何も言わない）", "h4a": "落ち着けよ。もうすぐ本当の商談をしようじゃないか。", "h4b": "いい子だ。", "p0": "パトカーが1番給油機に停まった。警察官が降りて、笑顔で近づいてくる。", "p1": "こんにちは！{beckerT}です。毎日この道をパトロールしているので、ごあいさつに。", "p2": "町へようこそ！お店は順調ですか？", "p3": "このあたりで何か困っていませんか？変なお客さんとか、レジのトラブルとか？", "p3a": "いいえ、今のところ平和です。", "p3b": "ありがとう、覚えておきます！", "p4": "よかった。何かあったらすぐ知らせてください。私もよく給油に来ますから。", "g0": "窓にスモークを貼った黒い車が1番給油機に停まった。スーツ姿の男が二人降りて、まっすぐあなたのほうへ来る。", "g1": "いいスタンドだな。本当にいい。俺はヴィトー、こっちは相棒のサルだ。", "g2": "これからちょくちょく給油に来る。友達同士で金は払わない。わかるな？", "g3": "満タンにしてくれるよな？あんたのためだ。", "g3a": "わかりました…今回だけ。", "g3b": "だめだ。ここではみんな燃料代を払う。", "g4a": "賢いな。またな。", "g4b": "残念だ。本当に残念だ。ここで何かが壊れたりしたら大変だよなあ…", "g5b": "また来るぜ。", "g6": "黒い車は満タンにして、代金を払わずに走り去った。", "q0": "{beckerT}のパトカーがまたスタンドに停まった。", "q1": "また会いましたね！ちょっと確認に。ここは何も問題ありませんか？", "q2a": "正直に言うと、あります。スーツの二人がタダで給油しようとして、脅してきたんです。", "q2b": "ええ、全部大丈夫です。", "q3a": "ヴィトーとサル？ずっと追っているんです。このあたりで手当たり次第にみかじめ料を取っている。", "q4a": "また来たら引き止めて、すぐ電話してください。2分で駆けつけます。", "q5a": "わかりました。ありがとう！", "q3b": "そうですか。いつでも電話してくださいね。", "r0": "黒い車が戻ってきた。ヴィトーとサルが店に入ってくる。今度は笑っていない。", "r1": "また来たぜ。考えたんだがな：これからは週 {x} のみかじめ料だ。", "r2": "ここで…何も起きないようにな。わかるだろ。", "r3a": "事務所からお金を取ってきます…（こっそり警察に通報）", "r3b": "どうぞ、お金です。", "r4a": "事務所で、こっそり{beckerT}に電話する。「来ました」と小声で。", "r5a": "金はどうした？一日中待つ気はねえぞ！", "r6a": "外でサイレンが鳴り響く。2台のパトカーが出口をふさいだ。", "r7a": "警察だ！手を上げろ、ヴィトー。サル、お前もだ。ゲームオーバーだ。", "r8a": "くそっ…", "r9a": "勇気ある行動に感謝します。この二人はもう誰にも迷惑をかけません。町から報奨金が出ました：{x}。", "r10a": "全部見てたよ！この話は広まるよ、もっとお客さんが来るはず。", "r11a": "{name} にようやく平和が戻った。", "r4b": "賢い選択だ。また来週な。", "rcReward": "報奨金・賞金", "rcExt": "みかじめ料", "nw_gang_h": "スタンドでゆすり集団逮捕", "nw_gang_t": "{name} の勇敢な店主のおかげで、警察は長く追っていたゆすり犯2人を逮捕した。{beckerT}は「あの電話がなければ捕まえられなかった」と語った。近所の人たちは誇らしげだ。", "rv_gang": "店主の態度が悪い。おすすめしない。", "c_lena": "{lena}", "r_lena": "お客さん", "c_opa": "{opa}", "r_opa": "常連さん", "c_biker": "{biker}", "r_biker": "ライダー", "c_tourist": "ルイージ", "r_tourist": "イタリア人観光客", "c_student": "{student}", "r_student": "学生", "c_mum": "{mum}", "r_mum": "お客さん", "m_flap_0": "若い女性がレンタカーの横で困った様子で手を振っている。", "m_flap_1": "すみません…この車の給油口ってどうやって開けるんですか？もう5分も探してて。", "m_flap_a": "フタを押すだけですよ。ほら！", "m_flap_b": "運転席の下に小さなレバーがあります。", "m_flap_c": "わからないです、すみません。", "m_flap_a2": "カチッ！うわ、恥ずかしい。ありがとう、優しいですね！これでコーヒーでもどうぞ。", "m_flap_b2": "あった！誰がこんな設計にしたの？ありがとう！", "m_flap_c2": "そうですか…向かいの整備工場で聞いてみます。", "m_fuel_0": "帽子をかぶったおじいさんがノズルを持ったまま近づいてくる。", "m_fuel_1": "孫が軽油を入れろって言うんだがね。フタには「ガソリン」って書いてある。どっちが正しい？", "m_fuel_a": "いつもフタに書いてあるほうです。だからガソリン！", "m_fuel_b": "お孫さんならわかってますよ。軽油！", "m_fuel_a2": "聞いてよかった！今夜は孫とじっくり話さんとな。", "m_fuel_b2": "2時間後、{deniz}から電話が。ガソリン車に軽油が入った車をレッカーしたそうだ。{opa}はご機嫌ななめだ。", "m_air_0": "革ジャンの男が軽トラでやってきた。荷台には後輪がパンクしたバイク。", "m_air_1": "よう！このへんで空気入れられるとこある？後ろがぺちゃんこなんだ。", "m_air_a": "空気入れは奥の左側。無料ですよ。", "m_air_b": "空気入れは少しお金がかかります。", "m_air_a2": "無料？さすが！バイク仲間に教えとくよ。", "m_air_b2": "空気に金取るのか…まあいいや、ほら。", "m_castle_0": "観光客を乗せた小型バスが停まった。サンハットにカメラの男性が降りてくる。", "m_castle_1": "Ciao！これはお城への道ですか？ナビが…えーと…壊れた。", "m_castle_a": "2キロまっすぐ行って、{klaus}の農場で左です。", "m_castle_b": "中へどうぞ、地図を描きますよ。", "m_castle_a2": "Grazie mille！これ、チップです！", "m_castle_b2": "すばらしい！じゃあまずは全員にコーヒーを！", "m_myth_0": "首にヘッドホンをかけた学生が小さな車に給油しながら、考え込むように給油機を見つめている。", "m_myth_1": "ねえ、朝に給油すると本当に少し多く入るの？燃料が冷たいから？", "m_myth_a": "少しはね。でもほんのわずか。", "m_myth_b": "いや、それは都市伝説。", "m_myth_a2": "へえ、物理の教授は正しかったんだ。ほんのちょっとね。", "m_myth_b2": "やっぱり！じゃあこれからはゆっくり寝てから来よう。", "m_dog_0": "女性がスタンド中を走り回りながら「クッキー！クッキー！」と叫んでいる。", "m_dog_1": "茶色い小さな犬を見ませんでした？クッキーっていうの。さっき車から飛び出しちゃって！", "m_dog_a": "店の裏を見てきます。", "m_dog_b": "すみません、見てないです。", "m_dog_a2": "ガスボンベの後ろで、クッキーがうれしそうにプレッツェルをかじっていた。", "m_dog_a3": "クッキー！ありがとう、ありがとう！プレッツェル代はもちろん払います。コーヒーもひとつ。", "m_dog_b2": "ああ…もう少し探してみます。", "m_dog_b3": "10分後、うれしそうな鳴き声が聞こえた。クッキーが戻ってきた。", "m_ev_0": "オープンカーの女性が入ってきたが、給油機には停まらない。", "m_ev_1": "ここってEV充電器ありますか？夫がどうしても電気自動車を買いたいって。", "m_ev_a": "まだないけど、検討中です！", "m_ev_b": "ここは本物の燃料だけです。", "m_ev_a2": "じゃあ、できたらまた来ますね。今日はもう一回ガソリンで。", "m_ev_b2": "ずいぶん昔ながらね。まあいいわ、コーヒーをひとつ。"},
ko:{"you": "나", "narr": "", "next": "다음", "c_vlog": "{vlog}", "r_vlog": "유튜버", "c_fire": "{fire}", "r_fire": "소방대", "c_groom": "{groom}", "r_groom": "신랑", "c_bride": "{bride}", "r_bride": "신부", "rcSafety": "소방 안전", "rcRepair": "수리", "vl0": "지붕에 카메라를 단 알록달록한 캠핑카가 들어온다. 젊은 여자가 셀카봉에 휴대폰을 달고 있다.", "vl1": "안녕하세요 여러분! {chan}의 {vlog}예요! 오늘은 이 근처 주유소를 리뷰할 거예요. 여기서 촬영해도 될까요?", "vl2a": "물론이죠, 찍으세요!", "vl2b": "여기서는 촬영하지 말아 주세요.", "vl3a": "좋아요! 주유가 얼마나 빠른지 보여 주세요!", "vl3b": "아, 아쉽네요. 안녕!", "vl4": "{vlog}이(가) 다시 와서 웃으며 휴대폰을 보여 준다.", "vl5": "이것 봐요! {name} 영상이 벌써 조회수 20만이에요. 오늘은 다들 여기서 주유하고 싶어 해요!", "vl6": "이번에 {vlog}은(는) 티셔츠 상자를 들고 왔다.", "vl7": "굿즈 타임! 당신 로고가 들어간 티셔츠예요. 같이 팔래요? 절반은 당신 몫이에요.", "vl8a": "좋아요, 반반!", "vl8b": "판매는 안 할게요.", "vl9a": "계약 성사! 첫 물량은 벌써 다 팔렸어요. 여기 {x}.", "vl9b": "괜찮아요, 팬들에게 선물할게요.", "fi0": "사다리를 실은 소방차가 주유소로 들어온다. 빨간 헬멧을 쓴 남자가 내린다.", "fi1": "의용소방대의 {fire}입니다. 이번 주에 모든 주유소의 안전 점검을 하고 있어요.", "fi2": "주유기 옆에 소화기가 없네요. {x}이면 저희가 전부 갖춰 드려요. 어떻게 할까요?", "fi3a": "네, 안전이 먼저죠.", "fi3b": "저한텐 너무 비싸요.", "fi4a": "현명하시네요. 이제 저희도 여기서 주유할게요.", "fi4b": "마음대로 하세요. 아무 일 없길 바랍니다.", "fi5": "소방대 전체가 주유하러 왔다. 대원들이 소방서 전체를 위해 커피를 산다.", "fi6": "고마워요! 근처에 주유소가 없었으면 큰일 날 뻔했어요.", "fi7": "갑자기 2번 주유기에 있는 차의 보닛에서 연기가 피어오른다! 운전자가 놀라 뛰쳐나온다.", "fi8a": "바로 새 소화기를 집어 든다. 치익, 불이 꺼졌다.", "fi9a": "무전으로 들었어요. 대응이 훌륭하네요! 소화기는 바로 이럴 때 쓰는 거예요.", "fi8b": "소화기가 없다! 소방대를 부르지만, 도착했을 때 주유기는 이미 망가져 있다.", "fi9b": "더 심해질 수도 있었어요. 수리비가 {x} 들 거예요. 소화기, 꼭 생각해 보세요!", "wd0": "리본으로 장식한 하얀 차가 경적을 울리며 들어온다. 뒤로 긴 차량 행렬이 따라온다.", "wd1": "안녕하세요! 저는 {groom}, 이쪽은 {bride}예요. 오늘 결혼하는데 차들이 전부 기름이 없어요!", "wd2": "도와주실 수 있나요? 식이 한 시간 뒤예요!", "wd3a": "축하해요! 최대한 빨리 다 채워 드릴게요.", "wd3b": "미안해요, 오늘은 너무 바빠요.", "wd4a": "고마워요! 빨리 넣어 주시면 팁에, 웨딩 케이크도 한 조각 드릴게요.", "wd4b": "아… 그럼 다른 데로 가야겠네요.", "wd5": "우편함에 사진이 든 카드가 있다. 신혼부부가 당신의 주유소 앞에 서 있다.", "wd6": "우리의 특별한 날을 구해 줘서 고마워요! 이 사진은 신문에도 실렸어요.", "wd7": "{groom}와(과) {bride}가 온 가족을 데리고 놀러 왔다.", "wd8": "다음 달에 제 여동생이 결혼해요. 모두에게 말해 뒀어요: 주유는 {name}에서만!", "c_mia": "{mia}", "r_mia": "푸드트럭", "c_rally": "{rally}", "r_rally": "팀 매니저", "c_taxi": "{taxi}", "r_taxi": "택시 회사 사장", "rcRent": "푸드트럭 자릿세", "fd0": "화려한 푸드트럭이 주유소로 들어와 한쪽에 선다. 요리사 모자를 쓴 젊은 여자가 뛰어내린다.", "fd1": "안녕하세요! 저는 {mia}예요. 제 {dish}는 이 동네 최고예요. 여기에 트럭을 세워도 될까요?", "fd2": "자릿세로 매일 {x} 드릴게요. 제 손님들도 분명 여기서 주유할 거예요!", "fd3a": "물론이죠, 세우세요!", "fd3b": "미안해요, 안 될 것 같아요.", "fd4a": "신난다! 내일 오픈해요. 이 냄새, 분명 좋아하실 거예요.", "fd4b": "아쉽네요. 다음에!", "fd5": "갑자기 푸드트럭이 깜깜해진다. {mia}이(가) 멀티탭을 들고 달려온다.", "fd6": "발전기가 고장 났어요! 전기 좀 쓸 수 있을까요? 안 그러면 {dish}가 다 식어요.", "fd7a": "물론이죠, 꽂으세요. 돈은 안 받아요.", "fd7b": "좋아요, 근데 전기 요금은 따로예요.", "fd8a": "천사세요! 손님들한테 다 말할게요.", "fd8b": "알겠어요… 전기 요금 {x} 여기요.", "fd9": "저녁, 주유소 위로 알록달록한 전구가 켜진다. {mia}이(가) 거리 파티를 열자 마을 사람 절반이 모였다.", "fd10": "이것 봐요! 다들 {dish}를 먹고 나서 여기서 주유해요. 오늘은 분명 기록적인 날이 될 거예요!", "fd11": "여기가 이렇게 북적이는 건 40년 만이야!", "ry0": "27번 랠리카가 굉음을 내며 주유소로 들어온다. 뒤에는 타이어를 실은 밴이 선다.", "ry1": "안녕하세요! {team}의 팀 매니저 {rally}입니다. 다음 주에 랠리가 이 주유소 앞을 지나가요.", "ry2": "차들을 위한 급유 지점이 필요해요. 고급 휘발유를 많이 쓰고, 빠르면 팁도 넉넉히 드려요. 함께하실래요?", "ry3a": "물론이죠, 함께해요!", "ry3b": "저한텐 너무 시끄러워요.", "ry4a": "좋아요! 앞으로 연습 차량도 자주 올 거예요.", "ry4b": "아쉽네요, 그럼 계속 가 볼게요.", "ry5": "랠리 날이다! 길가는 관중으로 가득하고, 차들이 줄줄이 주유하러 들어온다.", "ry6": "이제 1초가 중요해요! 빨리 넣으면 팁이 두둑해요.", "ry7": "{rally}이(가) 커다란 트로피를 안고 주유소로 들어온다.", "ry8": "우리가 이겼어요! 이제부터 {name} 로고가 우리 차에 붙어요.", "ry9": "랠리 전체 최고의 급유 지점 상금 {x}이에요!", "tx0": "노란 택시가 1번 주유기에 선다. 모자를 쓴 남자가 내려 가격판을 유심히 본다.", "tx1": "{taxi}입니다. 시내 택시 회사를 운영하고 있죠. 12대가 매일 주유해요.", "tx2": "5% 할인해 주면 우리 기사들은 전부 여기서만 주유할 거예요. 어때요?", "tx3a": "좋아요!", "tx3b": "여기는 할인 안 해요.", "tx4a": "약속한 겁니다! 내일부터 기사들이 와요.", "tx4b": "그럼 말고요. 경쟁 업체가 좋아하겠네요.", "tx5": "{taxi}이(가) 배낭을 들고 온다. 손님이 택시에 두고 내렸다고 한다.", "tx6": "노트북이랑 돈 봉투가 들어 있어요. 주인이 찾으러 올 때까지 맡아 줄 수 있어요?", "tx7a": "물론이죠. 바로 경찰에 알려서 주인에게 돌려줄게요.", "tx7b": "계산대 뒤에 두세요.", "tx8a": "한 시간 뒤, 안도한 대학생이 배낭을 찾으러 와서 감사의 뜻으로 {x}을 두고 간다.", "tx8b": "저녁에 주인이 배낭을 찾아가며 진심으로 고마워한다.", "tx9": "{taxi}이(가) 케이크를 들고 온다. 아이싱에는 “고마워요!”라고 쓰여 있다.", "tx10": "우리 기사들 모두 이 주유소를 사랑해요. 새 차 세 대를 샀는데 전부 여기서 주유할 거예요!", "c_helga": "{helgaT}", "r_helga": "옆집 농산물 가게", "c_klaus": "{klausT}", "r_klaus": "언덕 너머 농장", "c_deniz": "{deniz}", "r_deniz": "건너편 정비소", "c_becker": "{beckerT}", "r_becker": "경찰", "c_vito": "비토", "r_vito": "낯선 사람", "c_sal": "살", "r_sal": "낯선 사람", "n0": "문을 열자마자 첫 이웃들이 찾아온다.", "n1": "어머, 젊은이! 나는 {helga}예요. 옆집 농산물 가게를 하지. {name}이(가) 다시 문을 열다니 정말 반가워요.", "n2": "하나 알려 줄게요. 빨리 편의점을 열어요. 아침엔 다들 커피를 원하고, 진열대는 절대 비우면 안 돼요.", "n3": "안녕하세요! {klaus}예요. 언덕 너머에서 농사를 짓지요. 내 트랙터도 자주 여기서 주유할 거예요.", "n4": "신문은 매주 읽어요. 정유소에 불이 나거나 추수가 시작되면 경유값이 올라요. 그땐 가격을 올려도 돼요.", "n5": "안녕하세요, {deniz}예요. 건너편 정비소를 해요. 여기선 소문이 금방 퍼져요.", "n6": "서비스는 빠르게, 가격은 적정하게. 좋은 리뷰가 매일 손님을 늘려 줘요. 손이 모자라면 주유원을 고용하세요.", "n7": "모두 고마워요, 정말 도움이 됐어요! 언제든 커피 마시러 오세요.", "n8": "그럼요. 행운을 빌어요!", "nh0": "사과 바구니를 든 할머니가 옆집 농산물 가게에서 걸어온다.", "nthx": "고맙습니다, {helga}! 꼭 기억할게요.", "nk0": "트랙터가 덜컹거리며 주유소로 들어온다. 밀짚모자를 쓴 농부가 내려 모자를 살짝 들어 인사한다.", "nthx2": "조언 고마워요, {klaus}!", "nd0": "작업복을 입은 청년이 걸레로 손을 닦으며 건너편 정비소에서 걸어온다.", "h0": "그 검은 차가 또 왔다. 비토와 살은 인사도 없이 기름을 가득 채운다.", "h1": "또 왔어. 친구라면 자주 들러야지.", "h2": "외상으로 달아 둬, 알지? 아, 우린 돈 안 내.", "h3a": "이대로는 안 돼요!", "h3b": "(아무 말도 하지 않는다)", "h4a": "진정해. 곧 진짜 거래 얘기를 하자고.", "h4b": "착하네.", "p0": "순찰차가 1번 주유기에 선다. 경찰관이 내려 웃으며 다가온다.", "p1": "안녕하세요! {beckerT}입니다. 매일 이 길을 순찰하는데 인사드리러 왔어요.", "p2": "우리 마을에 오신 걸 환영해요! 장사는 잘되나요?", "p3": "이 근처에 문제는 없나요? 이상한 손님이나 계산대 문제 같은 거요.", "p3a": "아니요, 지금까진 조용해요.", "p3b": "고마워요, 기억해 둘게요!", "p4": "좋아요. 무슨 일 있으면 바로 알려 주세요. 저도 자주 주유하러 와요.", "g0": "창문을 짙게 선팅한 검은 차가 1번 주유기에 선다. 정장을 입은 두 남자가 내려 곧장 당신에게 걸어온다.", "g1": "주유소 좋네. 아주 좋아. 난 비토, 이쪽은 내 친구 살이야.", "g2": "앞으로 자주 주유하러 올 거야. 친구끼리는 돈 안 내는 거야, 알지?", "g3": "기름 가득 채워 줄 거지? 너를 위해서야.", "g3a": "알겠어요… 이번 한 번만.", "g3b": "안 돼요. 여기선 누구나 기름값을 내요.", "g4a": "현명하네. 또 보자고.", "g4b": "아쉽네. 정말 아쉬워. 여기 뭐라도 부서지면 큰일이잖아…", "g5b": "또 올 거야.", "g6": "검은 차가 기름을 가득 채우고 돈도 안 내고 떠난다.", "q0": "{beckerT}의 순찰차가 다시 주유소에 선다.", "q1": "또 뵙네요! 그냥 확인차 왔어요. 여기 별일 없죠?", "q2a": "솔직히 있어요. 정장 입은 두 남자가 공짜로 주유하려고 하고, 협박까지 했어요.", "q2b": "네, 다 괜찮아요.", "q3a": "비토와 살? 오래전부터 쫓고 있어요. 이 근처에서 닥치는 대로 보호비를 뜯고 다녀요.", "q4a": "또 오면 붙잡아 두고 바로 전화하세요. 2분이면 갑니다.", "q5a": "알겠어요. 고마워요!", "q3b": "알겠어요. 언제든 전화하세요.", "r0": "검은 차가 돌아왔다. 비토와 살이 가게로 들어온다. 이번엔 웃지 않는다.", "r1": "또 왔어. 생각해 봤는데, 이제부터 보호비는 매주 {x}이야.", "r2": "여기에… 아무 일도 없게. 알잖아.", "r3a": "사무실에서 돈 가져올게요… (몰래 경찰에 신고)", "r3b": "여기, 돈 가져가세요.", "r4a": "사무실에서 몰래 {beckerT}에게 전화한다. “왔어요.” 작게 속삭인다.", "r5a": "돈은? 하루 종일 기다릴 시간 없어!", "r6a": "밖에서 사이렌이 울린다. 순찰차 두 대가 출구를 막는다.", "r7a": "경찰이다! 손 들어, 비토. 살, 너도. 게임 끝이야.", "r8a": "젠장…", "r9a": "용기 내 주셔서 감사합니다. 이 둘은 이제 아무도 괴롭히지 못해요. 마을에서 포상금이 나왔어요: {x}.", "r10a": "다 봤어요! 소문이 퍼질 테니 손님이 더 늘 거예요.", "r11a": "{name}에 드디어 평화가 찾아왔다.", "r4b": "현명한 선택이야. 다음 주에 보자.", "rcReward": "포상금과 상금", "rcExt": "보호비", "nw_gang_h": "주유소에서 갈취범 검거", "nw_gang_t": "{name}의 용감한 사장 덕분에 경찰이 오랫동안 쫓던 갈취범 두 명을 체포했다. {beckerT}은(는) “그 전화가 없었다면 절대 못 잡았을 것”이라고 말했다. 이웃들은 자랑스러워한다.", "rv_gang": "사장 태도가 별로예요. 비추천.", "c_lena": "{lena}", "r_lena": "손님", "c_opa": "{opa}", "r_opa": "단골손님", "c_biker": "{biker}", "r_biker": "라이더", "c_tourist": "루이지", "r_tourist": "이탈리아 관광객", "c_student": "{student}", "r_student": "대학생", "c_mum": "{mum}", "r_mum": "손님", "m_flap_0": "젊은 여자가 렌터카 옆에서 난감한 얼굴로 손을 흔든다.", "m_flap_1": "저기요… 이 차 주유구 어떻게 열어요? 5분째 찾고 있어요.", "m_flap_a": "뚜껑을 그냥 누르면 돼요. 이렇게요!", "m_flap_b": "운전석 아래에 작은 레버가 있어요.", "m_flap_c": "모르겠어요, 미안해요.", "m_flap_a2": "딸깍! 아, 창피해라. 고마워요, 친절하시네요! 커피값 하세요.", "m_flap_b2": "찾았다! 누가 이렇게 만든 거야? 고마워요!", "m_flap_c2": "그렇군요… 건너편 정비소에 물어볼게요.", "m_fuel_0": "모자를 쓴 할아버지가 주유 노즐을 손에 든 채 다가온다.", "m_fuel_1": "손자가 경유를 넣으라던데, 뚜껑에는 “휘발유”라고 쓰여 있어. 어느 게 맞나?", "m_fuel_a": "항상 뚜껑에 쓰인 대로 넣으세요. 그러니까 휘발유!", "m_fuel_b": "손자분이 알겠죠. 경유!", "m_fuel_a2": "물어보길 잘했네! 오늘 저녁엔 손자랑 얘기 좀 해야겠어.", "m_fuel_b2": "두 시간 뒤 {deniz}에게서 전화가 온다. 휘발유 차에 경유를 넣은 차를 견인했단다. {opa}은(는) 전혀 기쁘지 않다.", "m_air_0": "가죽 재킷을 입은 남자가 픽업트럭을 몰고 온다. 짐칸에는 뒷바퀴가 펑크 난 오토바이가 있다.", "m_air_1": "저기요! 이 근처에 바람 넣을 데 있어요? 뒷바퀴가 다 빠졌어요.", "m_air_a": "공기 주입기는 뒤쪽 왼편이에요. 무료예요.", "m_air_b": "바람 넣는 건 약간 돈을 받아요.", "m_air_a2": "무료라고요? 멋져요! 오토바이 동호회에 알릴게요.", "m_air_b2": "바람에 돈을 받다니… 뭐, 여기요.", "m_castle_0": "관광객을 태운 미니버스가 선다. 챙 모자에 카메라를 든 남자가 내린다.", "m_castle_1": "Ciao! 이 길이 성으로 가는 길이에요? 내비가… 음… 고장 났어요.", "m_castle_a": "2킬로미터 직진하다가 {klaus}네 농장에서 좌회전하세요.", "m_castle_b": "들어오세요, 지도를 그려 드릴게요.", "m_castle_a2": "Grazie mille! 이건 팁이에요!", "m_castle_b2": "좋아요! 그럼 먼저 모두 커피 한 잔씩!", "m_myth_0": "목에 헤드폰을 건 대학생이 작은 차에 주유하며 생각에 잠긴 채 주유기를 본다.", "m_myth_1": "저기요, 아침에 주유하면 진짜 조금 더 들어가요? 연료가 차가워서?", "m_myth_a": "조금은요. 근데 아주 미미해요.", "m_myth_b": "아니요, 그건 속설이에요.", "m_myth_a2": "와, 물리 교수님 말이 맞았네. 아주 조금이요.", "m_myth_b2": "그럴 줄 알았어! 이제 푹 자고 와야지.", "m_dog_0": "한 여자가 주유소를 뛰어다니며 “쿠키! 쿠키!” 하고 계속 부른다.", "m_dog_1": "작은 갈색 강아지 못 보셨어요? 이름이 쿠키예요. 방금 차에서 뛰어내렸어요!", "m_dog_a": "가게 뒤를 볼게요.", "m_dog_b": "미안해요, 못 봤어요.", "m_dog_a2": "가스통 뒤에서 쿠키가 신나게 프레첼을 씹고 있다.", "m_dog_a3": "쿠키! 고마워요, 정말 고마워요! 프레첼값은 당연히 낼게요. 커피도 한 잔이요.", "m_dog_b2": "아… 좀 더 찾아볼게요.", "m_dog_b3": "10분 뒤 반가운 짖는 소리가 들린다. 쿠키가 돌아왔다.", "m_ev_0": "컨버터블을 탄 여자가 들어오지만 주유기 앞에 서지 않는다.", "m_ev_1": "여기 전기차 충전기 있어요? 남편이 전기차를 너무 사고 싶어 해서요.", "m_ev_a": "아직은 없지만 고민 중이에요!", "m_ev_b": "여기는 진짜 기름만 있어요.", "m_ev_a2": "그럼 생기면 다시 올게요. 오늘은 한 번 더 휘발유로.", "m_ev_b2": "꽤 옛날식이네요. 뭐, 커피나 한 잔 주세요."},
pl:{"you": "Ty", "narr": "", "next": "Dalej", "c_vlog": "{vlog}", "r_vlog": "Vlogerka", "c_fire": "{fire}", "r_fire": "Straż pożarna", "c_groom": "{groom}", "r_groom": "Pan młody", "c_bride": "{bride}", "r_bride": "Panna młoda", "rcSafety": "Ochrona przeciwpożarowa", "rcRepair": "Naprawy", "vl0": "Wjeżdża kolorowy kamper z kamerą na dachu. Młoda kobieta trzyma telefon na kijku do selfie.", "vl1": "Cześć wszystkim! Tu {vlog} z kanału {chan}! Dziś testuję stacje w okolicy. Mogę tu nagrywać?", "vl2a": "Jasne, nagrywaj!", "vl2b": "Proszę tu nie nagrywać.", "vl3a": "Super! Pokaż, jak szybko tankujesz!", "vl3b": "Szkoda. Pa!", "vl4": "{vlog} wraca i z uśmiechem pokazuje ci telefon.", "vl5": "Patrz! Mój film o {name} ma już 200 tysięcy wyświetleń. Dziś wszyscy chcą tankować tutaj!", "vl6": "Tym razem {vlog} przynosi karton koszulek.", "vl7": "Czas na merch! Koszulki z twoim logo. Sprzedajemy razem? Połowa dla ciebie.", "vl8a": "Jasne, pół na pół!", "vl8b": "Wolę nic nie sprzedawać.", "vl9a": "Umowa! Pierwsza partia już wyprzedana. Masz {x}.", "vl9b": "Spoko, rozdam je fanom.", "fi0": "Na stację wjeżdża wóz strażacki z drabiną. Wysiada mężczyzna w czerwonym hełmie.", "fi1": "{fire}, Ochotnicza Straż Pożarna. W tym tygodniu sprawdzamy bezpieczeństwo wszystkich stacji.", "fi2": "Przy dystrybutorach nie ma gaśnic. Za {x} wyposażymy całą stację. Co pan na to?", "fi3a": "Tak, bezpieczeństwo przede wszystkim.", "fi3b": "Za drogo dla mnie.", "fi4a": "Rozsądnie. Od teraz my też tankujemy u pana.", "fi4b": "Jak pan woli. Oby nic się nie stało.", "fi5": "Cała jednostka przyjeżdża zatankować. Strażacy kupują kawę dla całej remizy.", "fi6": "Dzięki! Bez stacji w okolicy mielibyśmy problem.", "fi7": "Nagle spod maski auta przy dystrybutorze 2 bucha dym! Kierowca w panice wyskakuje.", "fi8a": "Od razu chwytasz nową gaśnicę. Psssst, ogień zgaszony.", "fi9a": "Słyszałem przez radio. Świetna reakcja! Właśnie po to są gaśnice.", "fi8b": "Nie ma gaśnicy! Dzwonisz po straż, ale zanim przyjedzie, dystrybutor jest zniszczony.", "fi9b": "Mogło być gorzej. Naprawa kosztuje {x}. Niech pan pomyśli o gaśnicach!", "wd0": "Białe auto ze wstążkami wjeżdża na stację, trąbiąc. Za nim jedzie długi sznur samochodów.", "wd1": "Dzień dobry! Jestem {groom}, a to {bride}. Dziś bierzemy ślub, a wszystkie auta mają puste baki!", "wd2": "Pomoże pan? Ceremonia za godzinę!", "wd3a": "Gratulacje! Zatankuję wszystkich najszybciej, jak się da.", "wd3b": "Przykro mi, dziś mam za dużo pracy.", "wd4a": "Dziękujemy! Za szybkość będą napiwki i kawałek tortu weselnego.", "wd4b": "Och… to musimy szukać gdzie indziej.", "wd5": "W skrzynce leży kartka ze zdjęciem: para młoda przed twoją stacją.", "wd6": "Dziękujemy, że uratowałeś nasz wielki dzień! Zdjęcie trafiło nawet do gazety.", "wd7": "{groom} i {bride} przychodzą z całą rodziną.", "wd8": "Moja siostra bierze ślub w przyszłym miesiącu. Powiedzieliśmy wszystkim: tankujemy tylko na {name}!", "c_mia": "{mia}", "r_mia": "Food truck", "c_rally": "{rally}", "r_rally": "Kierownik zespołu", "c_taxi": "{taxi}", "r_taxi": "Właściciel korporacji taxi", "rcRent": "Opłata za miejsce food trucka", "fd0": "Kolorowy food truck wjeżdża na stację i staje z boku. Wyskakuje młoda kobieta w czapce kucharskiej.", "fd1": "Cześć! Jestem {mia}, a moje {dish} są najlepsze w okolicy. Mogę postawić tu food trucka?", "fd2": "Zapłacę ci {x} dziennie za miejsce. Moi klienci na pewno też będą tu tankować!", "fd3a": "Jasne, stawiaj!", "fd3b": "Wolę nie, przepraszam.", "fd4a": "Super! Otwieram jutro. Pokochasz ten zapach.", "fd4b": "Szkoda. Może następnym razem!", "fd5": "Nagle food truck gaśnie. {mia} przybiega z przedłużaczem.", "fd6": "Padł mi agregat! Mogę podłączyć się do twojego prądu? Inaczej {dish} wystygną.", "fd7a": "Jasne, podłączaj. Za darmo.", "fd7b": "Okej, ale prąd jest płatny.", "fd8a": "Jesteś aniołem! Powiem wszystkim klientom.", "fd8b": "Rozumiem… masz {x} za prąd.", "fd9": "Wieczorem nad stacją wiszą kolorowe lampki. {mia} urządziła imprezę uliczną i przyszło pół miasteczka.", "fd10": "Patrz! Wszyscy chcą {dish}, a potem tankują u ciebie. Dziś będzie rekordowy dzień!", "fd11": "Takiego ruchu nie było tu od czterdziestu lat!", "ry0": "Rajdówka z numerem 27 wpada z rykiem na stację. Za nią staje bus pełen opon.", "ry1": "Cześć! {rally}, kierownik zespołu {team}. W przyszłym tygodniu rajd przejeżdża obok twojej stacji.", "ry2": "Potrzebujemy punktu tankowania dla aut. Palą dużo benzyny premium i dają porządne napiwki za szybkość. Wchodzisz w to?", "ry3a": "Jasne, wchodzę!", "ry3b": "Za głośno jak dla mnie.", "ry4a": "Super! Nasze auta treningowe będą wpadać częściej.", "ry4b": "Szkoda, jedziemy dalej.", "ry5": "Dzień rajdu! Kibice tłoczą się przy drodze, a auta jedno po drugim wjeżdżają tankować.", "ry6": "Teraz liczy się każda sekunda! Szybkie tankowanie to wysokie napiwki.", "ry7": "{rally} wchodzi na stację z ogromnym pucharem.", "ry8": "Wygraliśmy! Od teraz logo {name} jest na naszych autach.", "ry9": "Oto {x} nagrody za najlepszy punkt tankowania całego rajdu!", "tx0": "Żółta taksówka staje przy dystrybutorze 1. Mężczyzna w czapce wysiada i dokładnie przygląda się cennikowi.", "tx1": "{taxi}, mam korporację taksówkową w mieście. Dwanaście aut tankuje codziennie.", "tx2": "Daj nam 5% rabatu, a wszyscy moi kierowcy będą tankować tylko u ciebie. Umowa?", "tx3a": "Umowa!", "tx3b": "U mnie nie ma rabatów.", "tx4a": "Trzymam za słowo! Moi kierowcy przyjadą od jutra.", "tx4b": "No to nic. Konkurencja się ucieszy.", "tx5": "{taxi} przychodzi z plecakiem. Pasażer zostawił go w taksówce.", "tx6": "W środku jest laptop i koperta z pieniędzmi. Przechowasz go, aż właściciel się zgłosi?", "tx7a": "Jasne. Od razu dam znać policji, żeby właściciel go odzyskał.", "tx7b": "Połóż go za kasą.", "tx8a": "Godzinę później zjawia się studentka, odbiera plecak z ulgą i zostawia {x} w podziękowaniu.", "tx8b": "Wieczorem właściciel odbiera plecak i serdecznie dziękuje.", "tx9": "{taxi} przychodzi z tortem. Na lukrze napis: „Dziękujemy!”", "tx10": "Moi kierowcy uwielbiają twoją stację. Kupiliśmy trzy nowe auta i wszystkie będą tankować tutaj!", "c_helga": "{helgaT}", "r_helga": "Sklepik z warzywami obok", "c_klaus": "{klausT}", "r_klaus": "Gospodarstwo za wzgórzem", "c_deniz": "{deniz}", "r_deniz": "Warsztat naprzeciwko", "c_becker": "{beckerT}", "r_becker": "Policja", "c_vito": "Vito", "r_vito": "Nieznajomy", "c_sal": "Sal", "r_sal": "Nieznajomy", "n0": "Ledwo otwierasz drzwi, a już przychodzą pierwsi sąsiedzi.", "n1": "Dzień dobry, młody człowieku! Jestem {helga}, mam sklepik z warzywami obok. Jak dobrze, że {name} znów działa.", "n2": "Mała rada: otwórz szybko sklep. Rano wszyscy chcą kawy, a półki nigdy nie mogą być puste.", "n3": "Dzień dobry! {klaus}, mam gospodarstwo za wzgórzem. Mój traktor będzie tu często tankował.", "n4": "Czytaj gazetę co tydzień. Gdy płonie rafineria albo zaczynają się żniwa, diesel drożeje. Wtedy możesz podnieść ceny.", "n5": "Hej, jestem {deniz}, prowadzę warsztat naprzeciwko. Tutaj plotki rozchodzą się szybko.", "n6": "Szybka obsługa, uczciwe ceny. Dobre opinie co dzień przyciągają więcej klientów. Jak nie dajesz rady, zatrudnij dystrybutorzystę.", "n7": "Dziękuję wszystkim, to bardzo pomaga! Zapraszam na kawę.", "n8": "Na pewno. Powodzenia!", "nh0": "Ze sklepiku obok nadchodzi starsza pani z koszykiem jabłek.", "nthx": "Dziękuję, pani Halino! Zapamiętam.", "nk0": "Na stację wtacza się terkoczący traktor. Rolnik w słomkowym kapeluszu wysiada i uchyla kapelusza.", "nthx2": "Dzięki za radę, {klaus}!", "nd0": "Od warsztatu naprzeciwko idzie młody mężczyzna w kombinezonie i wyciera ręce w szmatę.", "h0": "Znowu ten czarny samochód. Vito i Sal tankują do pełna bez słowa.", "h1": "Znowu my. Przyjaciele powinni się odwiedzać.", "h2": "Zapisz na nasz rachunek, co? A, przecież my nie płacimy.", "h3a": "Tak dalej być nie może!", "h3b": "(nic nie mówisz)", "h4a": "Spokojnie. Niedługo pogadamy o prawdziwym interesie.", "h4b": "Grzeczny.", "p0": "Radiowóz staje przy dystrybutorze 1. Policjant wysiada i z uśmiechem podchodzi.", "p1": "Dzień dobry! {beckerT}. Patroluję tę drogę codziennie, więc chciałem się przywitać.", "p2": "Witamy w naszym miasteczku! Interes się kręci?", "p3": "Są tu jakieś problemy? Dziwni klienci, kłopoty przy kasie?", "p3a": "Nie, na razie spokojnie.", "p3b": "Dzięki, zapamiętam!", "p4": "Dobrze. Gdyby coś się działo, od razu mi powiedz. Często tu tankuję.", "g0": "Czarne auto z przyciemnianymi szybami staje przy dystrybutorze 1. Wysiada dwóch mężczyzn w garniturach i idzie prosto do ciebie.", "g1": "Ładna stacja. Bardzo ładna. Jestem Vito, a to mój kumpel Sal.", "g2": "Będziemy tu często tankować. Między przyjaciółmi się nie płaci, rozumiesz?", "g3": "Zatankujesz nas do pełna, prawda? Dla twojego dobra.", "g3a": "Dobra… tylko ten jeden raz.", "g3b": "Nie. Tu każdy płaci za paliwo.", "g4a": "Mądrze. Do zobaczenia.", "g4b": "Szkoda. Naprawdę szkoda. Byłoby przykro, gdyby coś tu się zepsuło…", "g5b": "Jeszcze wrócimy.", "g6": "Czarne auto tankuje do pełna i odjeżdża bez płacenia.", "q0": "{beckerT} znowu zatrzymuje radiowóz na twojej stacji.", "q1": "Znowu się widzimy! Tylko sprawdzam: wszystko u ciebie w porządku?", "q2a": "Szczerze? Nie. Dwóch typów w garniturach chce tankować za darmo i mi grozi.", "q2b": "Tak, wszystko gra.", "q3a": "Vito i Sal? Szukamy ich od dawna. Wymuszają haracz w całej okolicy.", "q4a": "Jak wrócą, zatrzymaj ich i od razu dzwoń. Będziemy w dwie minuty.", "q5a": "Dobrze. Dziękuję!", "q3b": "W porządku. Moja propozycja jest aktualna: dzwoń, jak coś.", "r0": "Czarne auto wraca. Vito i Sal wchodzą do sklepu. Tym razem się nie uśmiechają.", "r1": "Znowu my. Przemyśleliśmy sprawę: od teraz nasza ochrona kosztuje {x} tygodniowo.", "r2": "Żeby nic się tu… nie stało. Rozumiesz.", "r3a": "Przyniosę pieniądze z biura… (po cichu dzwonisz na policję)", "r3b": "Proszę, macie pieniądze.", "r4a": "W biurze po cichu dzwonisz do policjanta. „Są tutaj” — szepczesz.", "r5a": "Gdzie kasa? Nie mamy całego dnia!", "r6a": "Na zewnątrz wyją syreny. Dwa radiowozy blokują wyjazd.", "r7a": "Policja! Ręce do góry, Vito. Ty też, Sal. Koniec gry.", "r8a": "Cholera…", "r9a": "Dziękuję za odwagę. Ci dwaj już nikogo tu nie będą nękać. Miasto wypłaca nagrodę: {x}.", "r10a": "Wszystko widziałem! Ludzie się dowiedzą i przyjdzie ich więcej.", "r11a": "Na {name} wreszcie wraca spokój.", "r4b": "Mądry wybór. Do zobaczenia za tydzień.", "rcReward": "Nagrody i premie", "rcExt": "Haracz", "nw_gang_h": "Szajka wymuszaczy zatrzymana na stacji", "nw_gang_t": "Dzięki odważnemu właścicielowi {name} policja zatrzymała dwóch od dawna poszukiwanych wymuszaczy. „Bez tego telefonu nigdy byśmy ich nie złapali” — mówi {beckerT}. Sąsiedzi są dumni.", "rv_gang": "Niemiły właściciel. Nie polecam.", "c_lena": "{lena}", "r_lena": "Klientka", "c_opa": "{opa}", "r_opa": "Stały klient", "c_biker": "{biker}", "r_biker": "Motocyklista", "c_tourist": "Luigi", "r_tourist": "Turysta z Włoch", "c_student": "{student}", "r_student": "Student", "c_mum": "{mum}", "r_mum": "Klientka", "m_flap_0": "Młoda kobieta stoi bezradnie przy wynajętym aucie i macha do ciebie.", "m_flap_1": "Przepraszam… jak się otwiera wlew paliwa w tym aucie? Szukam od pięciu minut.", "m_flap_a": "Wystarczy nacisnąć klapkę. Proszę!", "m_flap_b": "Pod fotelem kierowcy jest mała dźwignia.", "m_flap_c": "Nie wiem, przykro mi.", "m_flap_a2": "Klik! Ojej, ale wstyd. Dziękuję, jest pan kochany! To na kawę.", "m_flap_b2": "Jest! Kto to wymyślił? Dziękuję!", "m_flap_c2": "Aha… zapytam w warsztacie naprzeciwko.", "m_fuel_0": "Starszy pan w kaszkiecie podchodzi z pistoletem w ręce.", "m_fuel_1": "Wnuczek mówi, żeby lać diesla. A na klapce jest napisane „benzyna”. Co jest dobrze?", "m_fuel_a": "Zawsze to, co jest na klapce. Czyli benzyna!", "m_fuel_b": "Wnuczek na pewno wie. Diesel!", "m_fuel_a2": "Dobrze, że zapytałem! Wieczorem porozmawiam z tym łobuzem.", "m_fuel_b2": "Dwie godziny później dzwoni {deniz}: holował benzyniaka z dieslem w baku. {opa} wcale nie jest zadowolony.", "m_air_0": "Facet w skórzanej kurtce przyjeżdża pickupem. Na pace motocykl z flakiem z tyłu.", "m_air_1": "Siema! Gdzie tu można dopompować koło? Tylne całkiem zeszło.", "m_air_a": "Kompresor jest z tyłu po lewej. Za darmo.", "m_air_b": "Pompowanie kosztuje drobną opłatę.", "m_air_a2": "Za darmo? Szacun! Powiem chłopakom z klubu motocyklowego.", "m_air_b2": "Płacić za powietrze… no dobra, masz.", "m_castle_0": "Zatrzymuje się bus pełen turystów. Wysiada mężczyzna w kapeluszu z aparatem.", "m_castle_1": "Ciao! To droga do zamku? Moja nawigacja jest… jak to się mówi… zepsuta.", "m_castle_a": "Dwa kilometry prosto, potem w lewo przy gospodarstwie, które ma {klaus}.", "m_castle_b": "Zapraszam do środka, narysuję panu mapę.", "m_castle_a2": "Grazie mille! To dla pana!", "m_castle_b2": "Wspaniale! To najpierw kawa dla wszystkich!", "m_myth_0": "Student ze słuchawkami na szyi tankuje swoje małe autko i w zamyśleniu patrzy na dystrybutor.", "m_myth_1": "Słuchaj, czy rano naprawdę wchodzi więcej paliwa? Bo jest zimniejsze?", "m_myth_a": "Trochę, ale naprawdę minimalnie.", "m_myth_b": "Nie, to mit.", "m_myth_a2": "Ha, czyli profesor od fizyki miał rację. Odrobinę.", "m_myth_b2": "Wiedziałem! To od teraz się wysypiam przed tankowaniem.", "m_dog_0": "Kobieta biega po stacji i woła w kółko: „Ciastek! Ciastek!”", "m_dog_1": "Widział pan małego brązowego psa? Nazywa się Ciastek, wyskoczył z auta!", "m_dog_a": "Sprawdzę za sklepem.", "m_dog_b": "Przykro mi, nie widziałem.", "m_dog_a2": "Za butlami z gazem Ciastek radośnie zajada precla.", "m_dog_a3": "Ciastek! Dziękuję, dziękuję! Za precla oczywiście płacę. I jeszcze kawę.", "m_dog_b2": "Och… poszukam jeszcze.", "m_dog_b3": "Dziesięć minut później słychać radosne szczekanie. Ciastek wrócił.", "m_ev_0": "Kobieta w kabriolecie wjeżdża, ale nie staje przy dystrybutorze.", "m_ev_1": "Macie tu ładowarkę do elektryków? Mąż koniecznie chce kupić elektryka.", "m_ev_a": "Jeszcze nie, ale się zastanawiam!", "m_ev_b": "Tu jest tylko prawdziwe paliwo.", "m_ev_a2": "To wrócę, jak będzie. Dziś jeszcze benzyna.", "m_ev_b2": "Ale staroświecko. No dobrze, to poproszę kawę."},
nl:{"you": "Jij", "narr": "", "next": "Verder", "c_vlog": "{vlog}", "r_vlog": "Vlogger", "c_fire": "{fire}", "r_fire": "Brandweer", "c_groom": "{groom}", "r_groom": "Bruidegom", "c_bride": "{bride}", "r_bride": "Bruid", "rcSafety": "Brandveiligheid", "rcRepair": "Reparaties", "vl0": "Een bonte camper met een camera op het dak rijdt het terrein op. Een jonge vrouw houdt een telefoon aan een selfiestick.", "vl1": "Hoi allemaal! {vlog} hier van {chan}! Vandaag test ik tankstations in de buurt. Mag ik hier filmen?", "vl2a": "Tuurlijk, film maar!", "vl2b": "Liever niet filmen hier.", "vl3a": "Top! Laat zien hoe snel je tankt!", "vl3b": "Jammer. Doei!", "vl4": "{vlog} komt terug en laat je lachend haar telefoon zien.", "vl5": "Kijk! Mijn video over {name} heeft al 200.000 views. Vandaag wil iedereen hier tanken!", "vl6": "Deze keer heeft {vlog} een doos T-shirts bij zich.", "vl7": "Merchtijd! Shirts met jouw logo. Samen verkopen? De helft is voor jou.", "vl8a": "Leuk, fifty-fifty!", "vl8b": "Ik verkoop liever niks.", "vl9a": "Deal! De eerste lading is al uitverkocht. Hier, {x}.", "vl9b": "Geen probleem, ik geef ze weg aan de fans.", "fi0": "Een brandweerwagen met ladder rijdt het station op. Een man met een rode helm stapt uit.", "fi1": "{fire}, vrijwillige brandweer. Deze week controleren we de veiligheid bij alle tankstations.", "fi2": "Bij je pompen hangen geen blussers. Voor {x} rusten we alles uit. Wat zeg je ervan?", "fi3a": "Ja, veiligheid voorop.", "fi3b": "Te duur voor mij.", "fi4a": "Verstandig. Vanaf nu tanken wij ook bij jou.", "fi4b": "Zoals je wilt. Hopelijk gebeurt er niks.", "fi5": "De hele ploeg komt tanken. De brandweerlui kopen koffie voor de hele kazerne.", "fi6": "Bedankt! Zonder tankstation in de buurt hadden we een probleem.", "fi7": "Plotseling komt er rook onder de motorkap van een auto bij pomp 2! De bestuurder springt in paniek naar buiten.", "fi8a": "Je pakt meteen de nieuwe blusser. Pssst, het vuur is uit.", "fi9a": "Ik hoorde het via de portofoon. Snel gereageerd! Daar zijn blussers voor.", "fi8b": "Geen blusser in de buurt! Je belt de brandweer, maar tegen de tijd dat ze er zijn, is de pomp kapot.", "fi9b": "Het had erger kunnen zijn. De reparatie kost {x}. Denk eens na over blussers!", "wd0": "Een witte auto met linten rijdt toeterend het station op. Daarachter een lange stoet auto's.", "wd1": "Hallo! Ik ben {groom} en dit is {bride}. We trouwen vandaag en alle auto's staan droog!", "wd2": "Kun je ons helpen? De ceremonie begint over een uur!", "wd3a": "Gefeliciteerd! Ik tank jullie allemaal zo snel mogelijk vol.", "wd3b": "Sorry, te druk vandaag.", "wd4a": "Dank je! Snel tanken levert fooi op, en een stuk bruidstaart.", "wd4b": "Oh… dan moeten we ergens anders heen.", "wd5": "In de brievenbus zit een kaart met een foto: het bruidspaar voor jouw station.", "wd6": "Bedankt dat je onze grote dag hebt gered! De foto stond zelfs in de krant.", "wd7": "{groom} en {bride} komen langs met de hele familie.", "wd8": "Mijn zus trouwt volgende maand. We hebben het iedereen verteld: tanken doe je alleen bij {name}!", "c_mia": "{mia}", "r_mia": "Foodtruck", "c_rally": "{rally}", "r_rally": "Teammanager", "c_taxi": "{taxi}", "r_taxi": "Eigenaar taxibedrijf", "rcRent": "Standplaatsgeld foodtruck", "fd0": "Een vrolijk gekleurde foodtruck rijdt het station op en parkeert aan de zijkant. Een jonge vrouw met een koksmuts springt eruit.", "fd1": "Hoi! Ik ben {mia} en mijn {dish} zijn de lekkerste van de regio. Mag ik mijn foodtruck hier neerzetten?", "fd2": "Ik betaal je {x} per dag standplaatsgeld. Mijn klanten gaan vast ook bij jou tanken!", "fd3a": "Tuurlijk, zet maar neer!", "fd3b": "Liever niet, sorry.", "fd4a": "Yes! Ik open morgen. Je gaat die geur geweldig vinden.", "fd4b": "Jammer. Misschien een andere keer!", "fd5": "Plotseling wordt de foodtruck donker. {mia} rent op je af met een verlengsnoer.", "fd6": "Mijn aggregaat is kapot! Mag ik op jouw stroom? Anders worden mijn {dish} koud.", "fd7a": "Tuurlijk, sluit maar aan. Kost niks.", "fd7b": "Prima, maar de stroom reken ik wel af.", "fd8a": "Je bent een engel! Ik vertel het al mijn klanten.", "fd8b": "Snap ik… hier is {x} voor de stroom.", "fd9": "'s Avonds hangen er gekleurde lampjes boven het station. {mia} geeft een straatfeest en het halve dorp komt.", "fd10": "Kijk! Iedereen wil {dish} en tankt daarna bij jou. Vandaag wordt een recorddag!", "fd11": "Zo druk is het hier in veertig jaar niet geweest!", "ry0": "Een rallyauto met nummer 27 komt brullend het station op. Daarachter stopt een busje vol banden.", "ry1": "Hoi! {rally}, teammanager van {team}. Volgende week komt de rally langs jouw station.", "ry2": "We hebben een tankpunt nodig voor de auto's. Ze slurpen Super Plus en geven flinke fooien als het snel gaat. Doe je mee?", "ry3a": "Tuurlijk, ik doe mee!", "ry3b": "Te veel lawaai voor mij.", "ry4a": "Top! Onze trainingsauto's komen voortaan vaker langs.", "ry4b": "Jammer, dan rijden we door.", "ry5": "Het is rallydag! Toeschouwers staan rijen dik langs de weg en de auto's komen een voor een tanken.", "ry6": "Nu telt elke seconde! Snel tanken levert dikke fooien op.", "ry7": "{rally} komt het station binnen met een gigantische beker.", "ry8": "We hebben gewonnen! Vanaf nu staat het logo van {name} op onze auto's.", "ry9": "Hier is {x} prijzengeld voor het beste tankpunt van de hele rally!", "tx0": "Een gele taxi stopt bij pomp 1. Een man met een pet stapt uit en bekijkt het prijsbord aandachtig.", "tx1": "{taxi}, ik heb het taxibedrijf in de stad. Twaalf auto's die elke dag tanken.", "tx2": "Geef ons 5% korting en al mijn chauffeurs tanken alleen nog bij jou. Deal?", "tx3a": "Deal!", "tx3b": "Bij mij geen korting.", "tx4a": "Afgesproken! Mijn chauffeurs komen vanaf morgen.", "tx4b": "Dan niet. De concurrent zal blij zijn.", "tx5": "{taxi} komt aanlopen met een rugzak. Een passagier heeft hem in de taxi laten liggen.", "tx6": "Er zit een laptop in en een envelop met geld. Kun jij hem bewaren tot de eigenaar komt?", "tx7a": "Natuurlijk. Ik bel meteen de politie, dan krijgt de eigenaar hem terug.", "tx7b": "Leg hem maar achter de kassa.", "tx8a": "Een uur later haalt een opgeluchte studente de rugzak op en laat {x} als bedankje achter.", "tx8b": "'s Avonds haalt de eigenaar de rugzak op en bedankt je hartelijk.", "tx9": "{taxi} komt langs met een taart. Op het glazuur staat: 'Bedankt!'", "tx10": "Mijn chauffeurs zijn dol op je station. We hebben drie nieuwe auto's gekocht en die tanken allemaal hier!", "c_helga": "{helgaT}", "r_helga": "Boerderijwinkel naast de deur", "c_klaus": "{klausT}", "r_klaus": "Boerderij achter de heuvel", "c_deniz": "{deniz}", "r_deniz": "Garage aan de overkant", "c_becker": "{beckerT}", "r_becker": "Politie", "c_vito": "Vito", "r_vito": "Onbekende", "c_sal": "Sal", "r_sal": "Onbekende", "n0": "Je hebt de deur net open of de eerste buren komen al langs.", "n1": "Dag jongen! Ik ben {helga}, ik heb de boerderijwinkel hiernaast. Wat fijn dat {name} weer open is.", "n2": "Een tip: open snel een winkeltje. 's Ochtends wil iedereen koffie, en laat de schappen nooit leeg.", "n3": "Morgen! {klaus}, ik heb de boerderij achter de heuvel. Mijn trekker komt hier vaak tanken.", "n4": "Lees elke week de krant. Als de raffinaderij brandt of de oogst begint, wordt diesel duurder. Dan mag jij ook omhoog met je prijzen.", "n5": "Hé, ik ben {deniz}, ik heb de garage aan de overkant. Nieuws gaat hier snel rond.", "n6": "Snelle service, eerlijke prijzen. Goede reviews brengen elke dag meer klanten. Kun je het niet meer aan, neem dan een pompbediende aan.", "n7": "Bedankt allemaal, dat helpt echt! Kom gerust een kop koffie drinken.", "n8": "Zeker weten. Succes, jong!", "nh0": "Een oudere vrouw met een mand appels komt aanlopen vanuit de boerderijwinkel naast de deur.", "nthx": "Dank u wel, {helga}! Ik onthoud het.", "nk0": "Een trekker tuft het station op. Een boer met een strohoed stapt uit en tikt even tegen zijn hoed.", "nthx2": "Bedankt voor de tip, {klaus}!", "nd0": "Een jonge man in overall loopt over vanaf de garage aan de overkant en veegt zijn handen af aan een doek.", "h0": "Daar is die zwarte auto weer. Vito en Sal tanken zonder iets te zeggen vol.", "h1": "Daar zijn we weer. Vrienden moeten elkaar vaak opzoeken.", "h2": "Zet het maar op onze rekening, ja? O wacht, wij betalen niet.", "h3a": "Zo kan het niet doorgaan!", "h3b": "(je zegt niets)", "h4a": "Rustig maar. Binnenkort praten we over echte zaken.", "h4b": "Braaf.", "p0": "Een politieauto stopt bij pomp 1. Een agent stapt uit en komt glimlachend naar je toe.", "p1": "Goedendag! {beckerT}. Ik rijd hier elke dag surveillance, dus ik kom even kennismaken.", "p2": "Welkom in ons dorp! Loopt de zaak een beetje?", "p3": "Zijn er hier problemen? Rare klanten, gedoe bij de kassa?", "p3a": "Nee, tot nu toe rustig.", "p3b": "Bedankt, goed om te weten!", "p4": "Mooi. Als er iets is, laat het me meteen weten. Ik kom hier vaak tanken.", "g0": "Een zwarte auto met getinte ramen stopt bij pomp 1. Twee mannen in pak stappen uit en lopen recht op je af.", "g1": "Mooi station. Heel mooi. Ik ben Vito, en dit is mijn vriend Sal.", "g2": "We komen hier vaker tanken. Onder vrienden betaal je niet, snap je?", "g3": "Jij gooit ons wel even vol, toch? Voor je eigen bestwil.", "g3a": "Oké… alleen deze ene keer.", "g3b": "Nee. Hier betaalt iedereen voor zijn brandstof.", "g4a": "Verstandig. Tot ziens.", "g4b": "Jammer. Heel jammer. Het zou zonde zijn als hier iets kapotging…", "g5b": "We komen terug.", "g6": "De zwarte auto tankt vol en rijdt weg zonder te betalen.", "q0": "De politieauto van {beckerT} stopt weer bij je station.", "q1": "Daar ben ik weer! Even checken: is alles in orde hier?", "q2a": "Eerlijk gezegd niet. Twee mannen in pak willen gratis tanken en bedreigen me.", "q2b": "Ja, alles prima.", "q3a": "Vito en Sal? Die zoeken we al lang. Ze persen de hele regio af voor beschermingsgeld.", "q4a": "Als ze terugkomen, houd ze aan de praat en bel me meteen. We zijn er binnen twee minuten.", "q5a": "Doe ik. Bedankt!", "q3b": "Goed. Mijn aanbod blijft staan: bel me als er iets is.", "r0": "De zwarte auto is terug. Vito en Sal lopen de winkel in. Deze keer lachen ze niet.", "r1": "Daar zijn we weer. We hebben nagedacht: vanaf nu kost onze bescherming {x} per week.", "r2": "Zodat hier niks… gebeurt. Je snapt het wel.", "r3a": "Ik haal het geld uit het kantoor… (belt stiekem de politie)", "r3b": "Hier, neem het geld maar.", "r4a": "In het kantoor bel je stilletjes {beckerT}. 'Ze zijn er,' fluister je.", "r5a": "Waar blijft het geld? We hebben niet de hele dag!", "r6a": "Buiten loeien sirenes. Twee politieauto's blokkeren de uitgang.", "r7a": "Politie! Handen omhoog, Vito. Jij ook, Sal. Het spel is uit.", "r8a": "Verdomme…", "r9a": "Bedankt voor je moed. Die twee vallen hier niemand meer lastig. De gemeente geeft een beloning: {x}.", "r10a": "Ik heb alles gezien! Dit gaat rond, er komen vast meer mensen naar je toe.", "r11a": "Bij {name} keert eindelijk de rust terug.", "r4b": "Verstandige keuze. Tot volgende week.", "rcReward": "Beloningen & prijzen", "rcExt": "Beschermingsgeld", "nw_gang_h": "Afpersersbende opgepakt bij tankstation", "nw_gang_t": "Dankzij de moedige uitbater van {name} heeft de politie twee lang gezochte afpersers gearresteerd. 'Zonder dat telefoontje hadden we ze nooit gepakt,' zegt {beckerT}. De buren zijn trots.", "rv_gang": "Onvriendelijke eigenaar. Niet aan te raden.", "c_lena": "{lena}", "r_lena": "Klant", "c_opa": "{opa}", "r_opa": "Vaste klant", "c_biker": "{biker}", "r_biker": "Motorrijder", "c_tourist": "Luigi", "r_tourist": "Italiaanse toerist", "c_student": "{student}", "r_student": "Student", "c_mum": "{mum}", "r_mum": "Klant", "m_flap_0": "Een jonge vrouw staat hulpeloos bij haar huurauto en zwaait naar je.", "m_flap_1": "Sorry… hoe gaat de tankdop van deze auto open? Ik zoek al vijf minuten.", "m_flap_a": "Gewoon op het klepje drukken. Zo!", "m_flap_b": "Er zit een hendeltje onder de bestuurdersstoel.", "m_flap_c": "Geen idee, sorry.", "m_flap_a2": "Klik! Oeps, wat gênant. Dank je, wat aardig! Hier, voor een kop koffie.", "m_flap_b2": "Gevonden! Wie verzint zoiets? Bedankt!", "m_flap_c2": "Oké… dan vraag ik het bij de garage aan de overkant.", "m_fuel_0": "Een oudere heer met een pet komt aanlopen met het tankpistool in zijn hand.", "m_fuel_1": "Mijn kleinzoon zegt diesel. Maar op het klepje staat 'benzine'. Wat klopt er nou?", "m_fuel_a": "Altijd wat op het klepje staat. Dus benzine!", "m_fuel_b": "Uw kleinzoon weet het vast. Diesel!", "m_fuel_a2": "Goed dat ik het vroeg! Vanavond ga ik eens met die knul praten.", "m_fuel_b2": "Twee uur later belt {deniz}: hij heeft een benzineauto met diesel in de tank weggesleept. {opa} is niet blij.", "m_air_0": "Een man in een leren jack komt aanrijden met een pick-up. Achterin een motor met een lekke achterband.", "m_air_1": "Hé! Waar kan ik hier een band oppompen? De achterste is helemaal leeg.", "m_air_a": "De luchtpomp staat achter links. Gratis.", "m_air_b": "Oppompen kost een klein bedrag.", "m_air_a2": "Gratis? Respect! Dat vertel ik mijn motorclub.", "m_air_b2": "Betalen voor lucht… nou ja, hier.", "m_castle_0": "Een busje vol toeristen stopt. Een man met zonnehoed en camera stapt uit.", "m_castle_1": "Ciao! Is dit de weg naar het kasteel? Mijn navigatie is… hoe zeg je… kapot.", "m_castle_a": "Twee kilometer rechtdoor, dan links bij de boerderij van {klaus}.", "m_castle_b": "Kom binnen, ik teken een kaartje voor u.", "m_castle_a2": "Grazie mille! Dit is voor u!", "m_castle_b2": "Fantastisch! Dan eerst koffie voor iedereen!", "m_myth_0": "Een student met een koptelefoon om zijn nek tankt zijn kleine autootje en kijkt peinzend naar de pomp.", "m_myth_1": "Zeg, past er 's ochtends echt meer brandstof in? Omdat het kouder is?", "m_myth_a": "Een beetje, maar echt heel weinig.", "m_myth_b": "Nee, dat is een fabeltje.", "m_myth_a2": "Ha, dus mijn natuurkundeprof had gelijk. Een heel klein beetje.", "m_myth_b2": "Wist ik het! Dan slaap ik voortaan lekker uit.", "m_dog_0": "Een vrouw rent over het terrein en roept steeds: 'Koekje! Koekje!'", "m_dog_1": "Heeft u een klein bruin hondje gezien? Hij heet Koekje, hij sprong net uit de auto!", "m_dog_a": "Ik kijk even achter de winkel.", "m_dog_b": "Sorry, niet gezien.", "m_dog_a2": "Achter de gasflessen zit Koekje vrolijk op een pretzel te kauwen.", "m_dog_a3": "Koekje! Dank je, dank je! De pretzel betaal ik natuurlijk. En nog een koffie.", "m_dog_b2": "Oh… ik zoek nog even verder.", "m_dog_b3": "Tien minuten later hoor je blij geblaf. Koekje is terug.", "m_ev_0": "Een vrouw in een cabrio rijdt het terrein op, maar stopt niet bij een pomp.", "m_ev_1": "Hebben jullie een laadpaal voor elektrische auto's? Mijn man wil er per se eentje.", "m_ev_a": "Nog niet, maar ik denk erover na!", "m_ev_b": "Hier alleen echte brandstof.", "m_ev_a2": "Dan kom ik terug als die er is. Vandaag nog één keer benzine.", "m_ev_b2": "Wel heel ouderwets. Nou ja, doe dan maar een koffie."},
ar:{"you": "أنت", "narr": "", "next": "التالي", "c_vlog": "{vlog}", "r_vlog": "مدوّنة فيديو", "c_fire": "{fire}", "r_fire": "الإطفاء", "c_groom": "{groom}", "r_groom": "العريس", "c_bride": "{bride}", "r_bride": "العروس", "rcSafety": "السلامة من الحريق", "rcRepair": "الإصلاحات", "vl0": "تدخل عربة تخييم ملوّنة عليها كاميرا فوق السقف. شابة تحمل هاتفًا على عصا سيلفي.", "vl1": "مرحبًا يا جماعة! معكم {vlog} من قناة {chan}! اليوم أقيّم محطات الوقود في المنطقة. هل يمكنني التصوير هنا؟", "vl2a": "طبعًا، صوّري!", "vl2b": "من فضلك لا تصوّري هنا.", "vl3a": "رائع! أرني كم أنت سريع في التعبئة!", "vl3b": "خسارة. مع السلامة!", "vl4": "تعود {vlog} وتريك هاتفها مبتسمة.", "vl5": "انظر! فيديو {name} وصل إلى 200 ألف مشاهدة. اليوم الكل يريد التعبئة هنا!", "vl6": "هذه المرة تحمل {vlog} صندوقًا من القمصان.", "vl7": "وقت المنتجات! قمصان عليها شعارك. نبيعها معًا؟ النصف لك.", "vl8a": "موافق، مناصفة!", "vl8b": "أفضّل ألا أبيع شيئًا.", "vl9a": "اتفقنا! الدفعة الأولى نفدت بالفعل. تفضّل {x}.", "vl9b": "لا بأس، سأهديها للمتابعين.", "fi0": "تدخل سيارة إطفاء بسلّم إلى المحطة. ينزل رجل بخوذة حمراء.", "fi1": "أنا {fire} من فرقة الإطفاء التطوعية. هذا الأسبوع نفحص السلامة في كل المحطات.", "fi2": "لا توجد طفايات بجانب مضخاتك. مقابل {x} نجهّز كل شيء. ما رأيك؟", "fi3a": "نعم، السلامة أولًا.", "fi3b": "مكلف جدًا بالنسبة لي.", "fi4a": "قرار حكيم. من الآن سنعبّئ عندك نحن أيضًا.", "fi4b": "كما تشاء. أتمنى ألا يحدث شيء.", "fi5": "تأتي فرقة الإطفاء كلها للتعبئة. يشتري الرجال القهوة للمركز كله.", "fi6": "شكرًا! لولا وجود محطة قريبة لكنا في مشكلة.", "fi7": "فجأة يتصاعد دخان من تحت غطاء محرك سيارة عند المضخة 2! يقفز السائق مذعورًا.", "fi8a": "تمسك الطفاية الجديدة فورًا. ششش، انطفأت النار.", "fi9a": "سمعت ذلك على اللاسلكي. تصرّف رائع! لهذا وُجدت الطفايات.", "fi8b": "لا توجد طفاية! تتصل بالإطفاء، لكن حين يصلون تكون المضخة قد تلفت.", "fi9b": "كان يمكن أن يكون أسوأ. الإصلاح يكلّفك {x}. فكّر في الطفايات!", "wd0": "سيارة بيضاء مزيّنة بالشرائط تدخل المحطة وهي تطلق البوق. خلفها موكب طويل من السيارات.", "wd1": "مرحبًا! أنا {groom} وهذه {bride}. نتزوج اليوم وكل السيارات خزاناتها فارغة!", "wd2": "هل تساعدنا؟ الحفل بعد ساعة!", "wd3a": "مبروك! سأعبّئ للجميع بأسرع ما يمكن.", "wd3b": "آسف، اليوم مزدحم جدًا.", "wd4a": "شكرًا! السرعة تعني إكراميات وقطعة من كعكة العرس.", "wd4b": "آه… سنبحث عن مكان آخر إذن.", "wd5": "في صندوق البريد بطاقة مع صورة: العروسان أمام محطتك.", "wd6": "شكرًا لأنك أنقذت يومنا الكبير! الصورة نُشرت حتى في الجريدة.", "wd7": "يأتي {groom} و{bride} مع العائلة كلها.", "wd8": "أختي تتزوج الشهر القادم. أخبرنا الجميع: التعبئة فقط في {name}!", "c_mia": "{mia}", "r_mia": "عربة طعام", "c_rally": "{rally}", "r_rally": "مدير الفريق", "c_taxi": "{taxi}", "r_taxi": "صاحب شركة التاكسي", "rcRent": "إيجار مكان عربة الطعام", "fd0": "عربة طعام ملوّنة تدخل المحطة وتقف جانبًا. تقفز منها شابة بقبعة طاهٍ.", "fd1": "مرحبًا! أنا {mia}، و{dish} عندي هي الألذ في المنطقة. هل يمكنني إيقاف عربتي هنا؟", "fd2": "سأدفع لك {x} يوميًا إيجارًا للمكان. زبائني بالتأكيد سيعبّئون عندك أيضًا!", "fd3a": "طبعًا، تفضّلي!", "fd3b": "أفضّل لا، آسف.", "fd4a": "رائع! سأفتح غدًا. ستعشق هذه الرائحة.", "fd4b": "خسارة. ربما مرة أخرى!", "fd5": "فجأة تنطفئ أضواء عربة الطعام. تركض {mia} نحوك بسلك تمديد.", "fd6": "المولّد تعطّل! هل أستطيع استخدام كهربائك؟ وإلا ستبرد {dish}.", "fd7a": "طبعًا، وصّليها. مجانًا.", "fd7b": "حسنًا، لكن الكهرباء بثمنها.", "fd8a": "أنت ملاك! سأخبر كل زبائني.", "fd8b": "مفهوم… هذه {x} ثمن الكهرباء.", "fd9": "في المساء تتدلّى أضواء ملوّنة فوق المحطة. أقامت {mia} حفلة في الشارع وجاء نصف البلدة.", "fd10": "انظر! الكل يريد {dish} ثم يعبّئ عندك. اليوم سيكون يومًا قياسيًا!", "fd11": "لم تكن هذه المنطقة بهذه الحيوية منذ أربعين عامًا!", "ry0": "سيارة رالي تحمل الرقم 27 تدخل المحطة بهدير. خلفها تقف شاحنة صغيرة مليئة بالإطارات.", "ry1": "مرحبًا! أنا {rally}، مدير {team}. الأسبوع القادم يمرّ الرالي بجانب محطتك.", "ry2": "نحتاج نقطة تعبئة للسيارات. تستهلك الكثير من البنزين الممتاز وتعطي إكراميات سخية للسرعة. هل تشارك؟", "ry3a": "طبعًا، أنا معكم!", "ry3b": "ضجيج كثير بالنسبة لي.", "ry4a": "ممتاز! سيارات التدريب ستأتي كثيرًا من الآن.", "ry4b": "خسارة، سنكمل طريقنا إذن.", "ry5": "إنه يوم الرالي! الجماهير تملأ جانبي الطريق، والسيارات تدخل للتعبئة واحدة تلو الأخرى.", "ry6": "كل ثانية مهمة الآن! التعبئة السريعة تعني إكراميات كبيرة.", "ry7": "يدخل {rally} المحطة حاملًا كأسًا ضخمة.", "ry8": "لقد فزنا! من الآن شعار {name} على سياراتنا.", "ry9": "هذه {x} جائزة لأفضل نقطة تعبئة في الرالي كله!", "tx0": "سيارة تاكسي صفراء تقف عند المضخة 1. ينزل رجل بقبعة ويتفحّص لوحة الأسعار بعناية.", "tx1": "أنا {taxi}، أملك شركة التاكسي في المدينة. اثنتا عشرة سيارة تعبّئ كل يوم.", "tx2": "أعطنا خصم 5% وكل سائقيّ سيعبّئون عندك فقط. اتفقنا؟", "tx3a": "اتفقنا!", "tx3b": "لا خصومات عندي.", "tx4a": "كلمة شرف! سائقيّ يبدؤون من الغد.", "tx4b": "لا بأس إذن. المنافس سيفرح.", "tx5": "يأتي {taxi} حاملًا حقيبة ظهر. نسيها راكب في التاكسي.", "tx6": "فيها حاسوب محمول وظرف فيه مال. هل تحتفظ بها حتى يأتي صاحبها؟", "tx7a": "طبعًا. سأبلغ الشرطة فورًا لتعود إلى صاحبها.", "tx7b": "ضعها خلف الصندوق.", "tx8a": "بعد ساعة تأتي طالبة مرتاحة لتأخذ الحقيبة وتترك {x} شكرًا.", "tx8b": "في المساء يأخذ صاحب الحقيبة حقيبته ويشكرك من قلبه.", "tx9": "يأتي {taxi} حاملًا كعكة. مكتوب على الكريمة: «شكرًا!»", "tx10": "سائقيّ يحبون محطتك. اشترينا ثلاث سيارات جديدة وكلها ستعبّئ هنا!", "c_helga": "{helgaT}", "r_helga": "دكان المزرعة المجاور", "c_klaus": "{klausT}", "r_klaus": "المزرعة خلف التل", "c_deniz": "{deniz}", "r_deniz": "الورشة المقابلة", "c_becker": "{beckerT}", "r_becker": "الشرطة", "c_vito": "فيتو", "r_vito": "غريب", "c_sal": "سال", "r_sal": "غريب", "n0": "ما إن تفتح الباب حتى يصل أول الجيران.", "n1": "أهلًا يا بني! أنا {helga}، صاحبة دكان المزرعة المجاور. كم أنا سعيدة بعودة {name} للعمل.", "n2": "نصيحة صغيرة: افتح متجرًا بسرعة. في الصباح الكل يريد القهوة، ولا تترك الرفوف فارغة أبدًا.", "n3": "صباح الخير! أنا {klaus}، مزرعتي خلف التل. جراري سيعبّئ هنا كثيرًا.", "n4": "اقرأ الجريدة كل أسبوع. إذا احترقت المصفاة أو بدأ الحصاد يرتفع سعر الديزل. حينها يمكنك رفع أسعارك.", "n5": "أهلًا، أنا {deniz}، صاحب الورشة المقابلة. الأخبار تنتشر هنا بسرعة.", "n6": "خدمة سريعة وأسعار عادلة. التقييمات الجيدة تجلب زبائن أكثر كل يوم. وإذا لم تعد تلحق، وظّف عامل مضخة.", "n7": "شكرًا لكم جميعًا، هذا يساعد كثيرًا! تفضّلوا للقهوة في أي وقت.", "n8": "أكيد. بالتوفيق يا بني!", "nh0": "سيدة مسنّة تحمل سلة تفاح تأتي من دكان المزرعة المجاور.", "nthx": "شكرًا يا {helga}! سأتذكر ذلك.", "nk0": "جرّار يدخل المحطة بصوت متقطع. ينزل مزارع بقبعة من القش ويرفعها تحيةً.", "nthx2": "شكرًا على النصيحة يا {klaus}!", "nd0": "شاب بملابس العمل يأتي من الورشة المقابلة وهو يمسح يديه بقطعة قماش.", "h0": "تلك السيارة السوداء مرة أخرى. فيتو وسال يملآن الخزان دون أن يقولا شيئًا.", "h1": "عدنا. الأصدقاء يجب أن يتزاوروا.", "h2": "سجّلها على حسابنا، اتفقنا؟ آه صحيح، نحن لا ندفع.", "h3a": "لا يمكن أن يستمر هذا!", "h3b": "(لا تقول شيئًا)", "h4a": "اهدأ. قريبًا سنتحدث عن عمل حقيقي.", "h4b": "شاطر.", "p0": "سيارة شرطة تقف عند المضخة 1. ينزل شرطي ويتقدّم مبتسمًا.", "p1": "مرحبًا! أنا {beckerT}. أقوم بدورية على هذا الطريق كل يوم، فأردت أن أتعرّف عليك.", "p2": "أهلًا بك في بلدتنا! كيف تسير الأمور؟", "p3": "هل هناك أي مشاكل هنا؟ زبائن غريبون، متاعب عند الصندوق؟", "p3a": "لا، كل شيء هادئ حتى الآن.", "p3b": "شكرًا، سأتذكر!", "p4": "جيد. إذا حدث شيء، أخبرني فورًا. أنا أعبّئ هنا كثيرًا.", "g0": "سيارة سوداء بزجاج داكن تقف عند المضخة 1. ينزل رجلان ببدلتين ويتجهان نحوك مباشرة.", "g1": "محطة جميلة. جميلة جدًا. أنا فيتو، وهذا صديقي سال.", "g2": "سنعبّئ هنا كثيرًا من الآن. بين الأصدقاء لا أحد يدفع، مفهوم؟", "g3": "ستملأ لنا الخزان، صحيح؟ لمصلحتك.", "g3a": "حسنًا… هذه المرة فقط.", "g3b": "لا. هنا الجميع يدفع ثمن الوقود.", "g4a": "تصرّف ذكي. إلى اللقاء.", "g4b": "خسارة. خسارة حقًا. سيكون مؤسفًا لو انكسر شيء هنا…", "g5b": "سنعود.", "g6": "تملأ السيارة السوداء خزانها وتنطلق دون أن تدفع.", "q0": "سيارة {beckerT} تقف مجددًا في محطتك.", "q1": "نلتقي مجددًا! فقط أطمئن: هل كل شيء على ما يرام هنا؟", "q2a": "بصراحة لا. رجلان ببدلتين يريدان الوقود مجانًا ويهدّدانني.", "q2b": "نعم، كل شيء بخير.", "q3a": "فيتو وسال؟ نبحث عنهما منذ زمن. يبتزّان المنطقة كلها مقابل الحماية.", "q4a": "إذا عادا، أشغلهما واتصل بي فورًا. نصل خلال دقيقتين.", "q5a": "سأفعل. شكرًا!", "q3b": "حسنًا. عرضي قائم: اتصل بي إن حدث شيء.", "r0": "عادت السيارة السوداء. يدخل فيتو وسال المتجر. هذه المرة لا يبتسمان.", "r1": "عدنا. فكّرنا في الأمر: من الآن حمايتنا تكلّف {x} في الأسبوع.", "r2": "حتى لا يحدث هنا… أي شيء. أنت تفهم.", "r3a": "سأحضر المال من المكتب… (تتصل بالشرطة سرًّا)", "r3b": "تفضّلا، خذا المال.", "r4a": "في المكتب تتصل بـ{beckerT} بصمت. «إنهما هنا» تهمس.", "r5a": "أين المال؟ ليس لدينا اليوم كله!", "r6a": "في الخارج تدوّي صفارات الإنذار. سيارتا شرطة تغلقان المخرج.", "r7a": "الشرطة! ارفع يديك يا فيتو. وأنت أيضًا يا سال. انتهت اللعبة.", "r8a": "تبًّا…", "r9a": "شكرًا على شجاعتك. هذان لن يزعجا أحدًا هنا بعد اليوم. البلدية تمنحك مكافأة: {x}.", "r10a": "رأيت كل شيء! الخبر سينتشر وسيأتيك المزيد من الناس.", "r11a": "أخيرًا يعود الهدوء إلى {name}.", "r4b": "اختيار ذكي. نراك الأسبوع القادم.", "rcReward": "المكافآت والجوائز", "rcExt": "إتاوة الحماية", "nw_gang_h": "القبض على عصابة ابتزاز في محطة وقود", "nw_gang_t": "بفضل شجاعة صاحب {name} اعتقلت الشرطة مبتزَّين مطلوبين منذ زمن. يقول {beckerT}: «لولا ذلك الاتصال لما أمسكنا بهما أبدًا». الجيران فخورون.", "rv_gang": "صاحب المحطة غير لطيف. لا أنصح بها.", "c_lena": "{lena}", "r_lena": "زبونة", "c_opa": "{opa}", "r_opa": "زبون دائم", "c_biker": "{biker}", "r_biker": "سائق دراجة نارية", "c_tourist": "لويجي", "r_tourist": "سائح إيطالي", "c_student": "{student}", "r_student": "طالب", "c_mum": "{mum}", "r_mum": "زبونة", "m_flap_0": "شابة تقف حائرة بجانب سيارتها المستأجرة وتلوّح لك.", "m_flap_1": "عفوًا… كيف أفتح غطاء خزان الوقود في هذه السيارة؟ أبحث منذ خمس دقائق.", "m_flap_a": "فقط اضغطي على الغطاء. هكذا!", "m_flap_b": "هناك ذراع صغيرة تحت مقعد السائق.", "m_flap_c": "لا أعرف، آسف.", "m_flap_a2": "تك! يا للإحراج. شكرًا، أنت لطيف جدًا! هذه ثمن قهوة.", "m_flap_b2": "وجدتها! من صمّم هذا؟ شكرًا!", "m_flap_c2": "حسنًا… سأسأل في الورشة المقابلة.", "m_fuel_0": "رجل مسنّ بقبعة يقترب والمسدس في يده.", "m_fuel_1": "حفيدي يقول ديزل. لكن على الغطاء مكتوب «بنزين». أيهما الصحيح؟", "m_fuel_a": "دائمًا ما هو مكتوب على الغطاء. إذن بنزين!", "m_fuel_b": "حفيدك يعرف بالتأكيد. ديزل!", "m_fuel_a2": "جيد أنني سألت! الليلة سأتحدث مع ذلك الولد.", "m_fuel_b2": "بعد ساعتين يتصل {deniz}: سحب سيارة بنزين في خزانها ديزل. {opa} ليس سعيدًا أبدًا.", "m_air_0": "رجل بسترة جلدية يصل بشاحنة صغيرة. في الخلف دراجة نارية إطارها الخلفي مثقوب.", "m_air_1": "أهلًا! أين أنفخ الإطار هنا؟ الخلفي فارغ تمامًا.", "m_air_a": "منفاخ الهواء في الخلف على اليسار. مجانًا.", "m_air_b": "نفخ الإطار برسوم بسيطة.", "m_air_a2": "مجانًا؟ احترامي! سأخبر نادي الدراجات.", "m_air_b2": "أدفع مقابل الهواء… حسنًا، تفضّل.", "m_castle_0": "حافلة صغيرة مليئة بالسياح تتوقف. ينزل رجل بقبعة شمس وكاميرا.", "m_castle_1": "Ciao! هل هذا طريق القلعة؟ جهاز الملاحة… كيف أقول… معطّل.", "m_castle_a": "كيلومتران إلى الأمام، ثم يسارًا عند مزرعة {klaus}.", "m_castle_b": "تفضّل بالدخول، سأرسم لك خريطة.", "m_castle_a2": "Grazie mille! هذه لك!", "m_castle_b2": "رائع! إذن قهوة للجميع أولًا!", "m_myth_0": "طالب يعلّق سماعات على رقبته يعبّئ سيارته الصغيرة وينظر إلى المضخة متأملًا.", "m_myth_1": "قل لي، هل يدخل وقود أكثر حقًا في الصباح؟ لأنه أبرد؟", "m_myth_a": "قليلًا، لكنه فرق ضئيل جدًا.", "m_myth_b": "لا، هذه خرافة.", "m_myth_a2": "ها، إذن أستاذ الفيزياء كان محقًا. قليلًا جدًا.", "m_myth_b2": "كنت أعرف! من الآن سأنام جيدًا قبل التعبئة.", "m_dog_0": "امرأة تركض في أنحاء المحطة وتنادي مرارًا: «بسكوت! بسكوت!»", "m_dog_1": "هل رأيت كلبًا صغيرًا بنيًّا؟ اسمه بسكوت، قفز للتو من السيارة!", "m_dog_a": "سأنظر خلف المتجر.", "m_dog_b": "آسف، لم أره.", "m_dog_a2": "خلف أسطوانات الغاز يقضم بسكوت قطعة معجنات بسعادة.", "m_dog_a3": "بسكوت! شكرًا، شكرًا! سأدفع ثمن المعجنات طبعًا. وقهوة أيضًا.", "m_dog_b2": "آه… سأبحث أكثر.", "m_dog_b3": "بعد عشر دقائق تسمع نباحًا فرحًا. بسكوت عاد.", "m_ev_0": "امرأة في سيارة مكشوفة تدخل، لكنها لا تقف عند المضخة.", "m_ev_1": "هل لديكم شاحن للسيارات الكهربائية؟ زوجي يريد سيارة كهربائية بشدة.", "m_ev_a": "ليس بعد، لكنني أفكر في الأمر!", "m_ev_b": "هنا الوقود الحقيقي فقط.", "m_ev_a2": "إذن سأعود عندما يتوفر. اليوم بنزين مرة أخيرة.", "m_ev_b2": "تقليدي جدًا. حسنًا، قهوة إذن."},
};
const CAST = {
  de:{helga:'Helga', helgaT:'Oma Helga', klaus:'Klaus', klausT:'Bauer Klaus', deniz:'Jens', becker:'Becker', beckerT:'Polizeihauptmeister Becker', lena:'Lena', opa:'Herr Brettschneider', biker:'Dirk', student:'Jonas', mum:'Frau Schmidt', mia:'Mia', dish:'Currywurst', rally:'Max Kröger', team:'Team Blitz', taxi:'Herr Krause', vlog:'Finn', chan:'FinnFährt', fire:'Brandmeister Wolf', groom:'Tobias', bride:'Sarah'},
  en:{helga:'Maggie', helgaT:'Grandma Maggie', klaus:'Bill', klausT:'Farmer Bill', deniz:'Danny', becker:'Miller', beckerT:'Officer Miller', lena:'Emily', opa:'Mr. Thompson', biker:'Jake', student:'Tyler', mum:'Mrs. Johnson', mia:'Rosie', dish:'burgers', rally:'Ricky Hale', team:'Team Thunder', taxi:'Mr. Hughes', vlog:'Kayla', chan:'KaylaOnTheRoad', fire:'Chief Brooks', groom:'Ethan', bride:'Chloe'},
  tr:{helga:'Ayşe', helgaT:'Ayşe Nine', klaus:'Mehmet', klausT:'Çiftçi Mehmet', deniz:'Deniz', becker:'Yılmaz', beckerT:'Komiser Yılmaz', lena:'Elif', opa:'Hüseyin Amca', biker:'Cem', student:'Emre', mum:'Zeynep Hanım', mia:'Gül', dish:'döner', rally:'Kaan Bey', team:'Yıldırım Takımı', taxi:'Rıza Abi', vlog:'Berk', chan:'BerkYolda', fire:'Amir Hasan', groom:'Burak', bride:'Zehra'},
ru:{"helga": "Галина", "helgaT": "Бабушка Галина", "klaus": "Михаил", "klausT": "Фермер Михаил", "deniz": "Саша", "becker": "Петров", "beckerT": "Лейтенант Петров", "lena": "Анна", "opa": "Иван Сергеевич", "biker": "Макс", "student": "Дима", "mum": "Ольга", "mia": "Катя", "dish": "шаурма", "rally": "Олег Громов", "team": "«Молния»", "taxi": "Рустам", "vlog": "Лиза", "chan": "ЛизаВДороге", "fire": "Капитан Соколов", "groom": "Артём", "bride": "Маша"},
es:{"helga": "Carmen", "helgaT": "Abuela Carmen", "klaus": "Paco", "klausT": "Paco el granjero", "deniz": "Javi", "becker": "García", "beckerT": "Agente García", "lena": "Lucía", "opa": "Don Manuel", "biker": "Toni", "student": "Pablo", "mum": "Señora Ruiz", "mia": "Rosa", "dish": "tacos", "rally": "Rubén Vega", "team": "Equipo Rayo", "taxi": "Don Ramón", "vlog": "Alba", "chan": "AlbaEnRuta", "fire": "Capitán Morales", "groom": "Álvaro", "bride": "Laura"},
fr:{"helga": "Odette", "helgaT": "Mamie Odette", "klaus": "Gérard", "klausT": "Gérard, fermier", "deniz": "Karim", "becker": "Dubois", "beckerT": "Brigadier Dubois", "lena": "Camille", "opa": "M. Lefèvre", "biker": "Jojo", "student": "Théo", "mum": "Mme Martin", "mia": "Nina", "dish": "crêpes", "rally": "Marc Lambert", "team": "équipe Éclair", "taxi": "M. Benali", "vlog": "Inès", "chan": "InèsSurLaRoute", "fire": "Capitaine Moreau", "groom": "Julien", "bride": "Chloé"},
zh:{"helga": "李奶奶", "helgaT": "李奶奶", "klaus": "老张", "klausT": "农夫老张", "deniz": "小刘", "becker": "陈警官", "beckerT": "陈警官", "lena": "小雨", "opa": "王大爷", "biker": "阿强", "student": "小杰", "mum": "周阿姨", "mia": "小美", "dish": "煎饼果子", "rally": "赵磊", "team": "闪电车队", "taxi": "马老板", "vlog": "晴晴", "chan": "晴晴在路上", "fire": "消防队长郑勇", "groom": "浩然", "bride": "思琪"},
ja:{"helga": "ヨシコおばあちゃん", "helgaT": "ヨシコおばあちゃん", "klaus": "源さん", "klausT": "農家の源さん", "deniz": "ケンタ", "becker": "佐藤巡査", "beckerT": "佐藤巡査", "lena": "ユイ", "opa": "田中のおじいさん", "biker": "リュウ", "student": "ハルト", "mum": "山本さん", "mia": "ミオ", "dish": "たこ焼き", "rally": "大輔", "team": "チーム・イナズマ", "taxi": "松本社長", "vlog": "アカリ", "chan": "アカリの寄り道チャンネル", "fire": "消防団長の石田", "groom": "翔太", "bride": "美咲"},
ko:{"helga": "순자 할머니", "helgaT": "순자 할머니", "klaus": "만수 아저씨", "klausT": "농부 만수 아저씨", "deniz": "준호", "becker": "박 순경", "beckerT": "박 순경", "lena": "지은", "opa": "최 할아버지", "biker": "태식", "student": "민재", "mum": "이 여사", "mia": "하나", "dish": "떡볶이", "rally": "강민혁", "team": "번개 레이싱", "taxi": "오 사장", "vlog": "수아", "chan": "수아의 길 위 채널", "fire": "정 대장", "groom": "도윤", "bride": "서연"},
pl:{"helga": "pani Halina", "helgaT": "Pani Halina", "klaus": "Zbyszek", "klausT": "Rolnik Zbyszek", "deniz": "Kuba", "becker": "Nowak", "beckerT": "Posterunkowy Nowak", "lena": "Ola", "opa": "Pan Henryk", "biker": "Darek", "student": "Bartek", "mum": "Pani Ewa", "mia": "Zosia", "dish": "zapiekanki", "rally": "Marek Wiśniewski", "team": "Błyskawica Racing", "taxi": "Pan Ryszard", "vlog": "Kasia", "chan": "Kasia w Trasie", "fire": "Komendant Lewandowski", "groom": "Michał", "bride": "Agnieszka"},
nl:{"helga": "oma Riet", "helgaT": "Oma Riet", "klaus": "Henk", "klausT": "Boer Henk", "deniz": "Daan", "becker": "Bakker", "beckerT": "Agent Bakker", "lena": "Sanne", "opa": "Opa Gerrit", "biker": "Ruud", "student": "Thijs", "mum": "Mevrouw Jansen", "mia": "Fleur", "dish": "frietjes", "rally": "Bram Visser", "team": "Team Bliksem", "taxi": "Meneer Mulder", "vlog": "Lotte", "chan": "Lotte Onderweg", "fire": "Commandant Smit", "groom": "Jesse", "bride": "Femke"},
ar:{"helga": "الحاجة فاطمة", "helgaT": "الحاجة فاطمة", "klaus": "أبو سالم", "klausT": "المزارع أبو سالم", "deniz": "كريم", "becker": "حسن", "beckerT": "الشرطي حسن", "lena": "ليلى", "opa": "العم محمود", "biker": "طارق", "student": "يوسف", "mum": "أم خالد", "mia": "سلمى", "dish": "الشاورما", "rally": "رامي", "team": "فريق البرق", "taxi": "أبو جميل", "vlog": "نور", "chan": "نور على الطريق", "fire": "النقيب سعيد", "groom": "عمر", "bride": "ريم"},
};
function st(k, v){ let x = (STORY_T[settings.lang] && STORY_T[settings.lang][k]) ?? STORY_T.en[k] ?? k; v = Object.assign({name:esc(s.name||'Lacumexple')}, CAST[settings.lang] || CAST.en, v||{}); for (const a in v) x = x.split('{'+a+'}').join(v[a]); return x }
function portrait(id, extra){
  const S = 'stroke="#1C2230" stroke-width="4" stroke-linejoin="round"', T = 'stroke="#1C2230" stroke-width="3" stroke-linejoin="round"';
  const P = {helga:['#F2C9A0','#8FB3D9'], klaus:['#E8B48A','#C0392B'], deniz:['#C68B59','#2F5D9B'], becker:['#F0C29A','#2C4A7A'], vito:['#E0B48C','#1E1F24'], sal:['#D9A27A','#1E1F24'],
    lena:['#F5D7B8','#7B61FF'], opa:['#E8B48A','#6B4F2A'], biker:['#D9A27A','#2B2F36'], tourist:['#F2C9A0','#F28C28'], student:['#A86F4C','#2FA84F'], mum:['#C68B59','#E23B36'],
    mia:['#F5D7B8','#2FA84F'], rally:['#E8B48A','#1F5FBF'], taxi:['#D9A27A','#4A5568'],
    vlog:['#F2C9A0','#7B61FF'], fire:['#E8B48A','#2B2F36'], groom:['#F0C29A','#1E1F24'], bride:['#F5D7B8','#FFFFFF']}[id];
  const eyes = '<circle cx="41" cy="50" r="3" fill="#1C2230"/><circle cx="59" cy="50" r="3" fill="#1C2230"/>';
  const smile = `<path d="M41 62 Q50 69 59 62" fill="none" ${T} stroke-linecap="round"/>`;
  const shades = `<rect x="30" y="44" width="17" height="10" rx="3" fill="#1C2230"/><rect x="53" y="44" width="17" height="10" rx="3" fill="#1C2230"/><path d="M47 48h6" ${T}/>`;
  const suit = `<path d="M38 80 L50 106 L62 80Z" fill="#fff" ${T}/>`;
  let back = '', body = '', face = eyes + smile, top = '';
  if (id === 'helga'){ back = `<circle cx="50" cy="20" r="11" fill="#C9CDD3" ${T}/>`; body = `<path d="M34 92 H66 V120 H34Z" fill="#5DB35A" ${T}/>`;
    face = eyes + smile + `<circle cx="41" cy="50" r="7.5" fill="none" ${T}/><circle cx="59" cy="50" r="7.5" fill="none" ${T}/><path d="M48.5 50h3" ${T}/>`;
    top = `<path d="M24 47 Q24 22 50 22 Q76 22 76 47 Q70 32 50 32 Q30 32 24 47Z" fill="#C9CDD3" ${T}/>` }
  if (id === 'klaus'){ body = `<path d="M30 90 V120 M50 88 V120 M70 90 V120 M12 104 H88" stroke="#8E2A20" stroke-width="3"/>`;
    face = eyes + `<path d="M26 54 Q28 80 50 80 Q72 80 74 54 Q66 66 50 66 Q34 66 26 54Z" fill="#8A5A34" ${T}/><path d="M44 66 Q50 70 56 66" fill="none" ${T}/>`;
    top = `<ellipse cx="50" cy="31" rx="40" ry="8" fill="#E9C46A" ${T}/><path d="M30 31 Q32 10 50 10 Q68 10 70 31Z" fill="#E9C46A" ${T}/><path d="M31 26 H69" stroke="#C0392B" stroke-width="4"/>` }
  if (id === 'deniz'){ body = `<path d="M36 82 V120 M64 82 V120" stroke="#F2B705" stroke-width="5"/>`;
    face = eyes + smile + '<ellipse cx="63" cy="58" rx="5" ry="2.5" fill="#4A5568" opacity=".55"/>';
    top = `<path d="M24 43 Q24 20 50 20 Q76 20 76 43Z" fill="#E23B36" ${T}/><path d="M22 41 H82 Q86 45 80 47 H22Z" fill="#E23B36" ${T}/>` }
  if (id === 'becker'){ body = `<path d="M40 80 L50 92 L60 80" fill="none" ${T}/><path d="M68 98 l3 6 6 .5 -4.5 4 1.5 6 -6 -3.5 -6 3.5 1.5 -6 -4.5 -4 6 -.5Z" fill="#F2B705" stroke="#1C2230" stroke-width="2"/>`;
    face = eyes + `<path d="M38 60 Q44 55 50 59 Q56 55 62 60 Q56 64 50 61 Q44 64 38 60Z" fill="#5A3B22"/><path d="M44 66 Q50 69 56 66" fill="none" ${T}/>`;
    top = `<path d="M22 37 Q24 13 50 13 Q76 13 78 37Z" fill="#1F3A66" ${T}/><rect x="22" y="33" width="56" height="8" fill="#1C2230"/><path d="M24 41 Q50 50 76 41" fill="#1C2230" ${T}/><circle cx="50" cy="25" r="5" fill="#F2B705" stroke="#1C2230" stroke-width="2"/>` }
  if (id === 'vito'){ body = suit + '<path d="M48 84 H52 L54 102 L50 108 L46 102Z" fill="#B3262E" stroke="#1C2230" stroke-width="2"/>';
    face = shades + `<path d="M42 64 Q52 66 60 60" fill="none" ${T} stroke-linecap="round"/>`;
    top = '<path d="M24 45 Q22 20 50 20 Q78 20 76 45 Q72 28 50 28 Q30 28 24 45Z" fill="#1C2230"/>' }
  if (id === 'sal'){ body = suit + '<path d="M38 82 Q50 96 62 82" fill="none" stroke="#F2B705" stroke-width="3"/>';
    face = shades + `<path d="M42 64 H58" ${T} stroke-linecap="round"/><path d="M30 60 Q50 80 70 60" fill="none" stroke="#1C2230" stroke-width="1.5" stroke-dasharray="1 3" opacity=".5"/>` }
  if (id === 'lena'){ back = `<path d="M20 50 Q18 20 50 20 Q82 20 80 50 L82 92 Q66 98 50 96 Q34 98 18 92Z" fill="#7A4B2E" ${T}/>`;
    top = `<path d="M24 46 Q26 24 50 24 Q74 24 76 46 Q64 33 52 36 Q40 30 24 46Z" fill="#7A4B2E" ${T}/>` }
  if (id === 'opa'){ body = '<circle cx="50" cy="96" r="2.5" fill="#1C2230"/><circle cx="50" cy="108" r="2.5" fill="#1C2230"/>';
    face = eyes + `<path d="M37 60 Q50 53 63 60 Q50 66 37 60Z" fill="#E6E8EB" ${T}/>`;
    top = `<path d="M24 41 Q26 22 50 22 Q74 22 76 41Z" fill="#9AA3AE" ${T}/><path d="M20 41 H76 Q82 45 74 47 H22Z" fill="#9AA3AE" ${T}/>` }
  if (id === 'biker'){ body = '<path d="M50 80 V120" stroke="#BCC3CC" stroke-width="3"/>';
    face = eyes + `<path d="M28 58 Q32 78 50 78 Q68 78 72 58 Q62 70 50 70 Q38 70 28 58Z" fill="#5A3B22" ${T}/><path d="M43 64 Q50 68 57 64" fill="none" ${T}/>`;
    top = `<path d="M24 43 Q24 20 50 20 Q76 20 76 43Z" fill="#E23B36" ${T}/><circle cx="34" cy="31" r="2" fill="#fff"/><circle cx="50" cy="26" r="2" fill="#fff"/><circle cx="66" cy="33" r="2" fill="#fff"/>` }
  if (id === 'tourist'){ body = `<circle cx="28" cy="100" r="4" fill="#FFE27A"/><circle cx="74" cy="108" r="4" fill="#FFE27A"/><circle cx="40" cy="114" r="4" fill="#FFE27A"/><path d="M38 80 L62 98" stroke="#1C2230" stroke-width="2"/><rect x="56" y="96" width="20" height="14" rx="3" fill="#2B2F36" ${T}/><circle cx="66" cy="103" r="4" fill="#BCC3CC"/>`;
    face = eyes + `<path d="M39 60 Q50 72 61 60Z" fill="#fff" ${T}/>`;
    top = `<ellipse cx="50" cy="33" rx="42" ry="9" fill="#E9D8B4" ${T}/><path d="M30 33 Q30 14 50 14 Q70 14 70 33Z" fill="#E9D8B4" ${T}/>` }
  if (id === 'student'){ top = `<g fill="#1C2230">${[[28,36],[36,26],[48,21],[60,22],[70,29],[74,40]].map(([x,y])=>`<circle cx="${x}" cy="${y}" r="9"/>`).join('')}</g><path d="M30 78 Q50 94 70 78" fill="none" stroke="#E23B36" stroke-width="5"/><circle cx="30" cy="78" r="6" fill="#E23B36" ${T}/><circle cx="70" cy="78" r="6" fill="#E23B36" ${T}/>` }
  if (id === 'mum'){ back = '<circle cx="50" cy="18" r="10" fill="#1C2230"/>';
    face = eyes + smile + '<circle cx="24" cy="58" r="2.5" fill="#F2B705"/><circle cx="76" cy="58" r="2.5" fill="#F2B705"/>';
    top = '<path d="M24 47 Q24 22 50 22 Q76 22 76 47 Q70 30 50 32 Q30 30 24 47Z" fill="#1C2230"/>' }
  if (id === 'mia'){ back = `<path d="M70 40 Q94 50 86 80 Q78 64 68 56Z" fill="#B5502A" ${T}/>`; body = `<path d="M34 90 H66 V120 H34Z" fill="#fff" ${T}/>`;
    top = `<path d="M24 43 Q24 20 50 20 Q76 20 76 43Z" fill="#F28C28" ${T}/><circle cx="76" cy="30" r="5" fill="#F28C28" ${T}/>` }
  if (id === 'rally'){ body = '<path d="M14 104 H86" stroke="#F2B705" stroke-width="5"/><path d="M50 80 V120" stroke="#BCC3CC" stroke-width="3"/>';
    top = `<path d="M24 43 Q24 20 50 20 Q76 20 76 43Z" fill="#F2B705" ${T}/><path d="M22 41 H82 Q86 45 80 47 H22Z" fill="#F2B705" ${T}/><path d="M24 50 Q20 32 28 26" fill="none" stroke="#1C2230" stroke-width="4"/><rect x="17" y="46" width="10" height="14" rx="4" fill="#1C2230"/><path d="M22 60 Q30 70 40 66" fill="none" stroke="#1C2230" stroke-width="3"/>` }
  if (id === 'vlog'){ body = '<path d="M44 82 V98 M56 82 V98" stroke="#fff" stroke-width="3" stroke-linecap="round"/>';
    top = `<path d="M24 42 Q24 20 50 20 Q76 20 76 42Z" fill="#E23B36" ${T}/><path d="M12 36 H30 Q32 44 24 44 H12 Q8 40 12 36Z" fill="#E23B36" ${T}/>` }
  if (id === 'fire'){ body = '<path d="M12 106 H88 M12 114 H88" stroke="#F2B705" stroke-width="4"/>';
    face = eyes + `<path d="M38 60 Q44 55 50 59 Q56 55 62 60 Q56 64 50 61 Q44 64 38 60Z" fill="#7A4B2E"/><path d="M44 66 Q50 69 56 66" fill="none" ${T}/>`;
    top = `<path d="M20 44 Q20 14 50 14 Q80 14 80 44Z" fill="#E23B36" ${T}/><path d="M14 44 H86" stroke="#1C2230" stroke-width="5" stroke-linecap="round"/><rect x="44" y="20" width="12" height="10" rx="2" fill="#F2B705" stroke="#1C2230" stroke-width="2"/>` }
  if (id === 'groom'){ body = `<path d="M38 80 L50 104 L62 80Z" fill="#fff" ${T}/><path d="M43 84 L50 88 L57 84 L57 92 L50 88 L43 92Z" fill="#1C2230"/><circle cx="70" cy="94" r="5" fill="#E23B36" ${T}/>`;
    top = '<path d="M24 45 Q22 20 50 20 Q78 20 76 45 Q70 28 50 30 Q32 28 24 45Z" fill="#5A3B22"/>' }
  if (id === 'bride'){ back = `<path d="M18 40 Q16 12 50 10 Q84 12 82 40 L94 112 Q50 122 6 112Z" fill="#F4F6F8" ${T}/>`; body = '<path d="M38 84 Q50 92 62 84" fill="none" stroke="#F2B705" stroke-width="2.5"/>';
    top = `<path d="M24 46 Q26 22 50 22 Q74 22 76 46 Q64 32 50 34 Q36 32 24 46Z" fill="#C9A26B" ${T}/><circle cx="38" cy="24" r="4" fill="#F8BBD0" stroke="#1C2230" stroke-width="1.5"/><circle cx="50" cy="20" r="4" fill="#fff" stroke="#1C2230" stroke-width="1.5"/><circle cx="62" cy="24" r="4" fill="#F8BBD0" stroke="#1C2230" stroke-width="1.5"/>` }
  if (id === 'taxi'){ body = `<rect x="58" y="96" width="20" height="9" rx="2" fill="#F2C200" ${T}/>`;
    face = eyes + `<path d="M38 60 Q44 55 50 59 Q56 55 62 60 Q56 64 50 61 Q44 64 38 60Z" fill="#1C2230"/><path d="M44 66 Q50 70 56 66" fill="none" ${T}/>`;
    top = `<path d="M24 41 Q26 22 50 22 Q74 22 76 41Z" fill="#2B2F36" ${T}/><path d="M20 41 H76 Q82 45 74 47 H22Z" fill="#2B2F36" ${T}/>` }
  return `<svg class="por ${extra||''}" viewBox="0 0 100 120" aria-hidden="true">${back}<path d="M8 120 Q8 82 50 78 Q92 82 92 120Z" fill="${P[1]}" ${S}/>${body}<circle cx="50" cy="50" r="26" fill="${P[0]}" ${S}/>${face}${top}</svg>`;
}
const L_ = (w, k, o) => Object.assign({w, k}, o||{});
const SCENES = {
  n_helga:{lines:[L_('narr','nh0'), L_('helga','n1'), L_('helga','n2'), L_('you','nthx'), L_('helga','n8')], end:()=>goStage('n_klaus')},
  n_klaus:{lines:[L_('narr','nk0'), L_('klaus','n3'), L_('klaus','n4'), L_('you','nthx2')], end:()=>goStage('n_deniz')},
  n_deniz:{lines:[L_('narr','nd0'), L_('deniz','n5'), L_('deniz','n6'), L_('you','n7')], end:()=>goStage('police1')},
  police1:{car:'police', lines:[L_('narr','p0'), L_('becker','p1'), L_('becker','p2'),
    L_('becker','p3', {choices:[['p3a', ()=>[]], ['p3b', ()=>[]]]}), L_('becker','p4')],
    end:()=>goStage('gang1')},
  gang1:{car:'thief', lines:[L_('narr','g0'), L_('vito','g1'), L_('sal','g2'),
    L_('vito','g3', {choices:[
      ['g3a', ()=>[L_('vito','g4a')]],
      ['g3b', ()=>{ review(1); review(1); s.reviews.unshift({n:'Vito', sc:1, k:'rv_gang', d:s.day}); s.reviews = s.reviews.slice(0,5); return [L_('sal','g4b'), L_('vito','g5b')] }]]}),
    L_('narr','g6')],
    end:()=>{ const L = Math.min(70, s.tank.plus); s.tank.plus -= L; if (L > 0) book(s.today.theft, 'plus', L, L*s.price.plus); goStage('gang1b') }},
  gang1b:{car:'thief', lines:[L_('narr','h0'), L_('vito','h1'), L_('sal','h2', {choices:[
      ['h3a', ()=>[L_('vito','h4a')]],
      ['h3b', ()=>[L_('sal','h4b')]]]}), L_('narr','g6')],
    end:()=>{ const L = Math.min(70, s.tank.dsl); s.tank.dsl -= L; if (L > 0) book(s.today.theft, 'dsl', L, L*s.price.dsl); goStage('police2') }},
  police2:{car:'police', lines:[L_('narr','q0'), L_('becker','q1', {choices:[
      ['q2a', ()=>{ s.story.reported = true; return [L_('becker','q3a'), L_('becker','q4a'), L_('you','q5a')] }],
      ['q2b', ()=>[L_('becker','q3b')]]]})],
    end:()=>{ if (s.story.reported) goStage('gang2'); else s.story.next = s.day + 1 }},
  gang2:{car:'thief', lines:[L_('narr','r0'), L_('vito','r1'), L_('sal','r2', {choices:[
      ['r3a', ()=>{ s.story.caught = true; return [L_('narr','r4a'), L_('vito','r5a'), L_('narr','r6a', {car:'police'}), L_('becker','r7a', {car:'police', also:'vito'}), L_('sal','r8a', {car:'police'}), L_('becker','r9a', {car:'police'}), L_('helga','r10a'), L_('narr','r11a')] }],
      ['r3b', ()=>{ s.money -= 200; s.today.spent += 200; s.today.ext += 200; SFX.bad(); return [L_('vito','r4b')] }]]})],
    end:()=>{ if (s.story.caught){ s.money += 500; s.today.reward += 500; s.fame = Math.min(1, s.fame + .1); s.rating = Math.min(5, s.rating + .3);
        s.story.peace = true; goStage('done'); SFX.cash(); SFX.day() } else s.story.next = s.day + 2 }},
};
/* everyday customer stories, every 2–3 days */
const tipM = x => { s.money += x; s.today.tips += x };
const fameUp = x => { s.fame = Math.min(1, s.fame + x) };
function sellStory(id, n){
  if (!s.upg.shop || !s.unlocked.includes(id)) return; const k = Math.min(n, s.stock[id]||0); if (!k) return;
  s.stock[id] -= k; const e = k*PROD[id].price; s.money += e; s.today.shop += e; book(s.today.ps, id, k, e, k*prodCost(id));
}
const M = (id, k) => 'm_'+id+'_'+k;
function mini(id, who, veh, lines){ SCENES['mini_'+id] = {veh, lines, end:()=>miniDone(id)} }
mini('flap','lena',{type:'car', model:'hatch', color:'#E23B36'}, [L_('narr',M('flap',0)), L_('lena',M('flap',1), {choices:[
  [M('flap','a'), ()=>{ tipM(5); review(5); return [L_('lena',M('flap','a2'))] }],
  [M('flap','b'), ()=>{ review(5); return [L_('lena',M('flap','b2'))] }],
  [M('flap','c'), ()=>{ review(2); return [L_('lena',M('flap','c2'))] }]]})]);
mini('fuel','opa',{type:'car', model:'sedan', color:'#4A5568'}, [L_('narr',M('fuel',0)), L_('opa',M('fuel',1), {choices:[
  [M('fuel','a'), ()=>{ review(5); fameUp(.01); return [L_('opa',M('fuel','a2'))] }],
  [M('fuel','b'), ()=>{ review(1); review(1); return [L_('narr',M('fuel','b2'))] }]]})]);
mini('air','biker',{type:'car', model:'pickup', color:'#6B4F2A'}, [L_('narr',M('air',0)), L_('biker',M('air',1), {choices:[
  [M('air','a'), ()=>{ review(5); fameUp(.02); return [L_('biker',M('air','a2'))] }],
  [M('air','b'), ()=>{ tipM(2); review(3); return [L_('biker',M('air','b2'))] }]]})]);
mini('castle','tourist',{type:'car', model:'van', color:'#F2B705'}, [L_('narr',M('castle',0)), L_('tourist',M('castle',1), {choices:[
  [M('castle','a'), ()=>{ tipM(10); review(5); return [L_('tourist',M('castle','a2'))] }],
  [M('castle','b'), ()=>{ sellStory('coffee', 6); review(5); return [L_('tourist',M('castle','b2'))] }]]})]);
mini('myth','student',{type:'car', model:'micro', color:'#36AEE0'}, [L_('narr',M('myth',0)), L_('student',M('myth',1), {choices:[
  [M('myth','a'), ()=>{ review(5); return [L_('student',M('myth','a2'))] }],
  [M('myth','b'), ()=>{ review(4); return [L_('student',M('myth','b2'))] }]]})]);
mini('dog','mum',{type:'car', model:'kombi', color:'#2FA84F'}, [L_('narr',M('dog',0)), L_('mum',M('dog',1), {choices:[
  [M('dog','a'), ()=>{ sellStory('pretzel', 1); sellStory('coffee', 1); fameUp(.02); review(5); return [L_('narr',M('dog','a2')), L_('mum',M('dog','a3'))] }],
  [M('dog','b'), ()=>{ review(4); return [L_('mum',M('dog','b2')), L_('narr',M('dog','b3'))] }]]})]);
mini('ev','lena',{type:'car', model:'cabrio', color:'#E9EDF2'}, [L_('narr',M('ev',0)), L_('lena',M('ev',1), {choices:[
  [M('ev','a'), ()=>{ review(5); return [L_('lena',M('ev','a2'))] }],
  [M('ev','b'), ()=>{ sellStory('coffee', 1); review(3); return [L_('lena',M('ev','b2'))] }]]})]);
const MINIS = ['flap','fuel','air','castle','myth','dog','ev'];
function miniDone(id){
  const S = s.story; S.seenMini = (S.seenMini||[]).concat(id);
  S.miniDay = s.day + 2 + (Math.random() < .5 ? 1 : 0); S.miniT = Math.round(rnd(30, 140));
}
function miniTick(g){
  const S = s.story;
  if (!S.miniDay){ S.miniDay = Math.max(3, s.day + 2); S.miniT = Math.round(rnd(30, 140)) }
  if (s.day < S.miniDay || s.t < S.miniT) return;
  if ((g && Math.max(g.d, S.next||0) === s.day) || sideToday() || s.lastSceneDay === s.day){ S.miniDay = s.day + 1; return } // a bigger story owns today
  let pool = MINIS.filter(m=>!(S.seenMini||[]).includes(m));
  if (!pool.length){ S.seenMini = []; pool = MINIS.slice() }
  playScene('mini_' + pick(pool));
}
/* side stories, each with its own vehicle; [scene, day (first part: game day, later parts: days after the previous part), time] */
const SIDE = {food:[['f1',4,35],['f2',2,50],['f3',2,30]], vlog:[['v1',12,40],['v2',2,30],['v3',2,40]], rally:[['ry1',20,35],['ry2',2,20],['ry3',2,40]],
  taxi:[['tx1',26,35],['tx2',3,40],['tx3',3,40]], fire:[['fi1',34,35],['fi2',2,40],['fi3',3,50]], wedding:[['w1',41,30],['w2',2,40],['w3',3,40]]};
let sceneAns = null;
function sideNext(k){
  if (s.side[k] == null) s.side[k] = 0; // stories added in later updates
  const i = s.side[k]; if (i < 0 || i >= SIDE[k].length) return null;
  const [id, d, tt] = SIDE[k][i]; return {id, day: i ? (s.sideLast[k]||0) + d : d, t:tt};
}
function sideDone(k){
  s.sideDay = s.day; s.sideLast[k] = s.day;
  if (sceneAns === false){ s.side[k] = -1; return }
  if (sceneAns === true) s.sideOk[k] = 1;
  s.side[k]++; if (s.side[k] >= SIDE[k].length) s.side[k] = -1;
}
function sideTick(){
  if (s.sideDay === s.day || s.lastSceneDay === s.day) return false; // at most one story scene per day
  for (const k of Object.keys(SIDE)){ const n = sideNext(k); if (n && s.day >= n.day && s.t >= n.t){ playScene(n.id); return true } }
  return false;
}
const sideToday = () => s.sideDay === s.day || Object.keys(SIDE).some(k=>{ const n = sideNext(k); return n && n.day === s.day });
const yes = (k, more) => ()=>{ sceneAns = true; return more };
const no = (k, more) => ()=>{ sceneAns = false; return more };
const FOOD = {type:'foodtruck', color:'#F28C28'}, RALLY = {type:'rally', color:'#1F5FBF'}, TAXI = {type:'taxi', color:'#F2C200'},
  CAMPER = {type:'camper', color:'#7B61FF'}, FIRE = {type:'firetruck', color:'#E23B36'}, WEDDING = {type:'wedding', color:'#FFFFFF'};
Object.assign(SCENES, {
  f1:{veh:FOOD, lines:[L_('narr','fd0'), L_('mia','fd1'), L_('mia','fd2', {x:30, choices:[
      ['fd3a', yes('food', [L_('mia','fd4a')])], ['fd3b', no('food', [L_('mia','fd4b')])]]})], end:()=>sideDone('food')},
  f2:{veh:FOOD, lines:[L_('narr','fd5'), L_('mia','fd6', {choices:[
      ['fd7a', ()=>{ fameUp(.02); review(5); return [L_('mia','fd8a')] }], ['fd7b', ()=>{ tipM(10); return [L_('mia','fd8b', {x:10})] }]]})], end:()=>sideDone('food')},
  f3:{veh:FOOD, lines:[L_('narr','fd9'), L_('mia','fd10'), L_('helga','fd11')],
    end:()=>{ s.today.festival = 1; fameUp(.04); SFX.day(); sideDone('food') }},
  ry1:{veh:RALLY, lines:[L_('narr','ry0'), L_('rally','ry1'), L_('rally','ry2', {choices:[
      ['ry3a', yes('rally', [L_('rally','ry4a')])], ['ry3b', no('rally', [L_('rally','ry4b')])]]})], end:()=>sideDone('rally')},
  ry2:{veh:RALLY, lines:[L_('narr','ry5'), L_('rally','ry6')], end:()=>{ s.today.rally = 1; sideDone('rally') }},
  ry3:{veh:RALLY, lines:[L_('narr','ry7'), L_('rally','ry8'), L_('rally','ry9', {x:300})],
    end:()=>{ s.money += 300; s.today.reward += 300; fameUp(.06); SFX.cash(); SFX.day(); sideDone('rally') }},
  tx1:{veh:TAXI, lines:[L_('narr','tx0'), L_('taxi','tx1'), L_('taxi','tx2', {choices:[
      ['tx3a', yes('taxi', [L_('taxi','tx4a')])], ['tx3b', no('taxi', [L_('taxi','tx4b')])]]})], end:()=>sideDone('taxi')},
  tx2:{veh:TAXI, lines:[L_('narr','tx5'), L_('taxi','tx6', {choices:[
      ['tx7a', ()=>{ tipM(50); fameUp(.02); return [L_('narr','tx8a', {x:50})] }], ['tx7b', ()=>{ review(4); return [L_('narr','tx8b')] }]]})], end:()=>sideDone('taxi')},
  tx3:{veh:TAXI, lines:[L_('narr','tx9'), L_('taxi','tx10')], end:()=>{ s.sideOk.taxi = 2; fameUp(.03); sideDone('taxi') }},
  v1:{veh:CAMPER, lines:[L_('narr','vl0'), L_('vlog','vl1', {choices:[
      ['vl2a', yes('vlog', [L_('vlog','vl3a')])], ['vl2b', no('vlog', [L_('vlog','vl3b')])]]})], end:()=>sideDone('vlog')},
  v2:{veh:CAMPER, lines:[L_('narr','vl4'), L_('vlog','vl5')], end:()=>{ s.today.viral = 1; fameUp(.06); SFX.day(); sideDone('vlog') }},
  v3:{veh:CAMPER, lines:[L_('narr','vl6'), L_('vlog','vl7', {choices:[
      ['vl8a', ()=>{ s.money += 150; s.today.reward += 150; SFX.cash(); return [L_('vlog','vl9a', {x:150})] }],
      ['vl8b', ()=>{ fameUp(.03); return [L_('vlog','vl9b')] }]]})], end:()=>sideDone('vlog')},
  fi1:{veh:FIRE, lines:[L_('narr','fi0'), L_('fire','fi1'), L_('fire','fi2', {x:150, choices:[
      ['fi3a', ()=>{ sceneAns = true; s.sideFlag = Object.assign(s.sideFlag||{}, {ext:true}); s.money -= 150; s.today.spent += 150; s.today.safety += 150; return [L_('fire','fi4a')] }],
      ['fi3b', ()=>{ sceneAns = true; return [L_('fire','fi4b')] }]]})], end:()=>sideDone('fire')},
  fi2:{veh:FIRE, lines:[L_('narr','fi5'), L_('fire','fi6')], end:()=>{ sellStory('coffee', 8); fameUp(.02); sideDone('fire') }},
  w1:{veh:WEDDING, lines:[L_('narr','wd0'), L_('groom','wd1'), L_('bride','wd2', {choices:[
      ['wd3a', yes('wedding', [L_('groom','wd4a')])], ['wd3b', no('wedding', [L_('bride','wd4b')])]]})],
    end:()=>{ if (sceneAns) s.today.wedding = 1; sideDone('wedding') }},
  w2:{veh:WEDDING, lines:[L_('narr','wd5'), L_('groom','wd6')], end:()=>{ fameUp(.04); sideDone('wedding') }},
  w3:{veh:WEDDING, lines:[L_('narr','wd7'), L_('bride','wd8', {also:'groom'})], end:()=>{ s.sideOk.wedding = 2; fameUp(.03); sideDone('wedding') }},
});
// the fire depends on whether you bought the extinguishers
SCENES.fi3 = {veh:{type:'car', model:'kombi', color:'#4A5568'},
  get lines(){ return (s.sideFlag||{}).ext ? [L_('narr','fi7'), L_('narr','fi8a', {car:'firetruck'}), L_('fire','fi9a', {car:'firetruck'})]
    : [L_('narr','fi7'), L_('narr','fi8b', {car:'firetruck'}), L_('fire','fi9b', {car:'firetruck', x:400})] },
  end:()=>{ if ((s.sideFlag||{}).ext){ fameUp(.05); review(5); SFX.cash() } else { s.money -= 400; s.today.spent += 400; s.today.repair += 400; review(1); SFX.bad() } sideDone('fire') }};
Object.assign(SCENES, {
});
let scene = null;
function playScene(id){
  sceneAns = null; s.lastSceneDay = s.day;
  scene = {id, lines:SCENES[id].lines.slice(), i:0}; paused = true; hold = null;
  renderScene(); $('#story').hidden = false; tone(784,.15,'triangle',.1); tone(988,.25,'triangle',.1,.12);
}
function renderScene(){
  const L = scene.lines[scene.i], sc = SCENES[scene.id], car = L.car || sc.car, who = L.w;
  const vals = {x:eur(L.x ?? (who==='becker' ? 500 : 200))};
  const kind = who === 'narr' ? 'narr' : who === 'you' ? 'me' : '';
  const por = kind ? '' : portrait(who) + (L.also ? portrait(L.also, 'two') : '');
  const vo = L.car ? {type:L.car} : sc.veh || (car ? {type:car} : null);
  const veh = vo ? `<div class="veh">${vehicleSVG(Object.assign({color: vo.type==='police' ? '#fff' : vo.type==='firetruck' ? '#E23B36' : '#2B2F36'}, vo))}</div>` : '';
  const head = kind === 'narr' ? '' : `<div class="who"><b>${kind==='me' ? st('you') : st('c_'+who)}</b>${kind ? '' : `<span>${st('r_'+who)}</span>`}</div>`;
  const acts = L.choices ? `<div class="dlg-choices">${L.choices.map((c,k)=>`<button class="btn ${k?'alt':''}" data-act="dlg-choice" data-c="${k}">${st(c[0])}</button>`).join('')}</div>`
    : `<button class="btn go dlg-next" data-act="dlg-next">${st('next')}</button>`;
  $('#storyBody').innerHTML = `<div class="story-stage"><div class="bgart">${bgArt(s.upg.station)}</div>${veh}${por}</div>
    <div class="speech-box ${kind}">${head}<p>${st(L.k, vals)}</p>${acts}</div>`;
}
function sceneNext(){
  scene.i++;
  if (scene.i >= scene.lines.length){
    const sc = SCENES[scene.id]; scene = null; $('#story').hidden = true;
    sc.end && sc.end(); save(); render(); resume(); return;
  }
  renderScene(); SFX.click();
}
function sceneChoice(k){
  const L = scene.lines[scene.i], extra = L.choices[k][1]() || [];
  scene.lines.splice(scene.i + 1, 0, ...extra); sceneNext();
}
// when each part of the story happens: earliest day and time of day (15 s = 1 hour, the day starts at 06:00)
const STAGES = {n_helga:{d:1,t:15}, n_klaus:{d:1,t:30}, n_deniz:{d:1,t:45},
  police1:{d:10,t:20}, gang1:{d:13,t:40}, gang1b:{d:15,t:40}, police2:{d:17,t:20}, gang2:{d:19,t:40}};
function goStage(k){ s.story.stage = k; s.story.next = 0 }
const STORY_ORDER = ['neighbors','n_helga','n_klaus','n_deniz','police1','gang1','gang1b','police2','gang2','done'];
// true once the scene k has been played (the story has moved past it)
const storyReached = k => !!s.story && STORY_ORDER.indexOf(s.story.stage) > STORY_ORDER.indexOf(k);
function storyTick(){
  const S = s.story; if (!S || scene || !s.seen) return;
  if (S.stage === 'neighbors') S.stage = 'n_helga';
  const g = STAGES[S.stage];
  if (g && s.day >= Math.max(g.d, S.next||0) && s.t >= g.t){ playScene(S.stage); return }
  if (g && Math.max(g.d, S.next||0) === s.day) return; // the main story owns today
  if (sideTick()) return;
  miniTick(g);
}

/* ---------- tutorial ---------- */
let tutStep = 0, tutMode = 'new';
function tutArt(i){
  const nm = esc(s.name || 'Lacumexple');
  switch (i){
    case 0: { const a = decL(0.09,2), b = ''; return `<div class="tut-art"><div class="bgart">${bgArt(0)}</div><div class="mini-sign"><b>${nm.toUpperCase()}</b><div class="mini-led" style="padding:2px 8px"><span class="led" style="font-size:30px">${a}<sup>${b}</sup></span></div></div></div>` }
    case 1: { const a = decL(0.09,2), b = ''; return `<div class="tut-art"><div class="mini-led"><span class="led">${a}<sup>${b}</sup></span><span class="mini-btns"><i>+</i><i>−</i></span></div></div>` }
    case 2: return `<div class="tut-art light"><div class="mini-lane"><div class="pump"><div class="scr">24 L</div><div class="num">1</div></div><div class="mini-body"><div class="bar"><i style="width:55%"></i></div><div class="bar thin"><i style="width:45%;background:var(--warn)"></i></div>${MODELS.suv.svg('#36AEE0')}</div></div></div>`;
    case 3: return `<div class="tut-art light"><div class="mini-grid">${['truck','old','police','thief'].map(ty=>`<div>${vehicleSVG({type:ty, color:ty==='truck'?'#E23B36':'#8B1E2D'})}<span class="sp-tag ${ty}">${t('sp_'+ty)}</span></div>`).join('')}</div></div>`;
    case 4: return `<div class="tut-art light"><div class="mini-tanks">${FUELS.map((f,k)=>`<div>${fN(f.id)}<div class="bar"><i style="width:${[70,12,45][k]}%;background:${k===1?'var(--bad)':f.color}"></i></div></div>`).join('')}<span class="btn" style="align-self:flex-end;font-size:13px">${t('fill')}</span></div></div>`;
    case 5: return `<div class="tut-art light"><div class="mini-shop">${personSVG('#F2C9A0','#7B61FF')}<div class="bubble"><div class="wants"><div class="want got">☕</div><div class="want">🥨</div><div class="want">🥤</div></div></div></div></div>`;
    case 6: return `<div class="tut-art light"><div style="display:flex;flex-direction:column;align-items:center;gap:8px"><span class="mini-stars">★★★★☆</span><div class="mini-fame"><div class="fame-h"><b>${t('fameLbl')}</b></div><div class="bar"><i></i></div></div></div></div>`;
    case 7: return `<div class="tut-art light"><div class="mini-tabs">${['tStock','tDeals','tUpg','tStaff','tReport'].map(k=>`<span>${t(k)}</span>`).join('')}</div></div>`;
    case 8: return `<div class="tut-art light"><div style="display:flex;gap:14px;align-items:center"><div class="mini-rc"><b style="text-align:center;display:block">${nm.toUpperCase()}</b><div><span>${t('b_rent')}</span><span>${eur(90)}</span></div><div><span>${t('b_power')}</span><span>${eur(48)}</span></div><div class="tot"><span>${t('rcProfit')}</span><span style="color:#1F7A3A">+${eur(312)}</span></div></div><div class="masthead" style="font-size:22px;border:0;font-family:var(--blackletter)">${t('paperName')}</div></div></div>`;
    default: return `<div class="tut-art light"><div class="mini-bank">${bankerSVG(false)}<div class="statement"><small>${t('balance')}</small><b>${eur(-120)}</b></div></div></div>`;
  }
}
function renderTut(){
  const steps = t('tut'), n = steps.length, [title, body] = steps[tutStep], last = tutStep === n-1;
  const nm = esc(s.name || 'Lacumexple');
  $('#tutBody').innerHTML = `<div class="tut-top"><span>${t('tutStep',{i:tutStep+1, n})}</span>${last ? '' : `<button class="tut-skip" data-act="${tutMode==='new'?'start':'tut-close'}">${t('tutSkip')}</button>`}</div>
    ${tutArt(tutStep)}
    <h2>${title.split('{name}').join(nm)}</h2>
    <div class="tut-text">${body}</div>
    <div class="tut-dots">${steps.map((_,k)=>`<i class="${k===tutStep?'on':''}"></i>`).join('')}</div>
    <div class="tut-nav"><button class="btn alt" data-act="tut" data-d="-1" ${tutStep?'':'disabled'}>${t('tutBack')}</button>
    ${last ? `<button class="btn go" data-act="${tutMode==='new'?'start':'tut-close'}">${t(tutMode==='new'?'tutGo':'tutDone')}</button>` : `<button class="btn go" data-act="tut" data-d="1">${t('tutNext')}</button>`}</div>`;
}
function openTut(mode){ tutMode = mode; tutStep = 0; renderTut(); $('#intro').hidden = false; $('#intro').scrollTop = 0 }
function tutGo(d){ const n = t('tut').length; tutStep = Math.max(0, Math.min(n-1, tutStep + d)); renderTut(); $('#intro').scrollTop = 0; SFX.click() }
(()=>{ // swipe between tutorial pages
  let x0 = null;
  $('#intro').addEventListener('pointerdown', e=>{ x0 = e.clientX });
  $('#intro').addEventListener('pointerup', e=>{ if (x0 == null) return; const dx = e.clientX - x0; x0 = null; if (Math.abs(dx) > 60) tutGo(dx < 0 ? 1 : -1) });
})();
function showMenu(){ paused = true; hold = null; menuView = 'main'; renderMenu(); $('#menu').hidden = false }
function hideMenu(){
  $('#menu').hidden = true; paused = !s.seen; last = performance.now();
  if (s.seen) nextPopup();
}
function resume(){
  if ($('#menu').hidden && $('#intro').hidden && $('#paper').hidden && $('#bank').hidden && $('#rc').hidden && $('#story').hidden){ paused = false; last = performance.now() }
}
// end of day order: receipt → bank (if broke) → weekly newspaper → play
function nextPopup(){
  if (s.receiptPending && s.receipt) showReceipt(false);
  else if (s.bankPending) showBank();
  else if (s.paperPending) showPaper();
  else resume();
}

/* ---------- daily statement ---------- */
function renderReceipt(view){
  const r = s.receipt; if (!r) return;
  const row = (a,q,e,cls='')=>`<div class="rc-row ${cls}"><span>${a}</span><span>${q}</span><span>${e}</span></div>`;
  const sum = o => Object.values(o).reduce((a,x)=>a+x.e,0);
  const marg = o => Object.values(o).reduce((a,x)=>a+(x.e-x.c),0);
  const none = `<div class="rc-none">— ${t('rcNone')} —</div>`;
  const items = (o, nm, unit, showMargin) => {
    const e = Object.entries(o); if (!e.length) return none;
    return e.map(([k,x])=>row(nm(k), unit(x.q), eur(x.e)) + (showMargin ? `<div class="rc-sub">${t('rcMargin',{x:eur(x.e-x.c)})}</div>` : '')).join('');
  };
  const L = q => fmtL(q), N = q => q + '×';
  const fsT = sum(r.fs), psT = sum(r.ps), fbT = sum(r.fb), pbT = sum(r.pb), billT = r.bills.reduce((a,x)=>a+x[1],0);
  r.st = r.st || 0;
  const wsT = sum(r.ws||{}), tips = r.tips||0, fine = r.fine||0, ext = r.ext||0, reward = r.reward||0;
  const wcT = r.wc||0, shT = r.sh||0;
  const rentT = r.rent||0;
  const inT = fsT + psT + wsT + tips + reward + wcT + shT + rentT, outT = fbT + pbT + r.up + r.dl + r.st + billT + r.loanPay + r.tax + fine + ext + (r.safety||0) + (r.repair||0);
  const profit = inT - outT, start = r.end + (r.payoff||0) - profit - r.loanIn;
  let loanBox = '';
  if (!view && s.loan && s.loan.type === 'month'){
    const left = s.loan.n - s.loan.paid, x = s.loan.amount*left/s.loan.n, can = s.money >= x;
    loanBox = `<div class="rc-loan"><b>${t('rcLoanLeft',{x:eur(s.loan.daily*left), n:left})}</b>
      <button class="btn" data-act="payoff" ${can?'':'disabled'}>${t('rcPayoff',{x:eur(x)})}</button>
      <span>${can ? t('rcPayoffSave',{x:eur(s.loan.daily*left - x)}) : t('rcPayoffNo')}</span></div>`;
  }
  $('#rcBody').innerHTML = `
    <div class="rc-head"><b>${esc(r.name.toUpperCase())}</b><span>${t('rcTitle')}</span><span>${t('paperWeek',{w:Math.ceil(r.day/7), d:r.day})} · 22:00</span></div>
    ${row(t('rcStart'),'',eur(start),'rc-strong')}
    ${r.loanIn ? row(t('rcLoanIn'),'','+'+eur(r.loanIn)) : ''}
    <div class="rc-sec">${t('rcIn')}</div>
    <div class="rc-lbl">${t('rcFuelSold')}</div>${items(r.fs, fN, L, true)}
    <div class="rc-lbl">${t('rcShopSold')}</div>${items(r.ps, pN, N, true)}
    ${wsT ? `<div class="rc-lbl">${t('rcWash')}</div>` + items(r.ws, ()=>t('rcWash'), N) : ''}
    ${rentT ? row(st('rcRent'),'',eur(rentT)) : ''}${wcT ? row(t('rcWc'), (r.wcN||0)+'×', eur(wcT)) : ''}${shT ? row(t('rcShower'), (r.shN||0)+'×', eur(shT)) : ''}
    ${tips ? row(t('rcTips'),'',eur(tips)) : ''}${reward ? row(st('rcReward'),'',eur(reward)) : ''}
    ${row(t('rcTotalIn'),'',eur(inT),'rc-total')}
    <div class="rc-sub">${t('rcGross')}: ${eur(marg(r.fs) + marg(r.ps))}</div>
    <div class="rc-sec">${t('rcOut')}</div>
    <div class="rc-lbl">${t('rcFuelBought')}</div>${items(r.fb, fN, L)}
    <div class="rc-lbl">${t('rcGoodsBought')}</div>${items(r.pb, pN, N)}
    ${r.up || r.dl || r.st ? `<div class="rc-lbl">${t('upgTitle')}</div>` : ''}
    ${r.up ? row(t('rcUpg'),'',eur(r.up)) : ''}${r.dl ? row(t('rcDeals'),'',eur(r.dl)) : ''}${r.st ? row(t('rcStaff'),'',eur(r.st)) : ''}
    <div class="rc-lbl">${t('rcBills')}</div>${r.bills.map(([k,a])=>row(t(k),'',eur(a))).join('')}
    ${r.loanPay ? row(t(r.loanType==='day'?'rcDayLoan':'rcLoan'), r.loanIdx, eur(r.loanPay)) : ''}
    ${r.tax ? row(t('rcTax'),'15%',eur(r.tax)) : ''}
    ${fine ? row(t('rcFine'),'',eur(fine)) : ''}${ext ? row(st('rcExt'),'',eur(ext)) : ''}${r.safety ? row(st('rcSafety'),'',eur(r.safety)) : ''}${r.repair ? row(st('rcRepair'),'',eur(r.repair)) : ''}
    ${row(t('rcTotalOut'),'',eur(outT),'rc-total')}
    <div class="rc-result"><span>${t('rcProfit')}</span><b class="${profit>=0?'pos':'neg'}">${profit>=0?'+':''}${eur(profit)}</b></div>
    ${r.payoff ? row(t('rcPaid'),'','−'+eur(r.payoff)) : ''}
    ${row(t('rcEnd'),'',eur(r.end),'rc-strong')}
    ${loanBox}
    ${r.ana || r.mgr ? `<div class="rc-foot" style="margin-bottom:4px">${[r.ana ? t('rcAna',{n:r.ana}) : '', r.mgr ? t('rcMgr',{n:r.mgr}) : ''].filter(Boolean).join(' · ')}</div>` : ''}
    <div class="rc-foot">${t('rcFoot',{c:r.cars, l:r.lost})}${r.rating ? ` · ★ ${dec(r.rating,1)}` : ''}${r.fame != null ? ` · ${t('fameLbl')} ${Math.round(r.fame*100)} %` : ''}</div>
    ${Object.keys(r.theft||{}).length ? `<div class="rc-foot" style="color:#C62A25;margin-top:-8px">${Object.entries(r.theft).map(([k,x])=>t('rcTheft',{l:fmtL(x.q), f:fN(k), x:eur(x.e)})).join('<br>')}</div>` : ''}
    <button class="btn go" data-act="rc-close">${view ? t('rcBack') : t('rcClose')}</button>`;
}
function payoffLoan(){
  const L = s.loan; if (!L || L.type !== 'month') return;
  const x = L.amount*(L.n - L.paid)/L.n; if (s.money < x) return;
  s.money -= x; s.receipt.payoff = (s.receipt.payoff||0) + x; s.receipt.end = s.money; s.loan = null;
  save(); toast(t('loanDone')); SFX.cash(); renderReceipt(false); render();
}
function showReceipt(view){ paused = true; hold = null; renderReceipt(view); $('#rc').dataset.view = view ? '1' : ''; $('#rc').hidden = false; $('#rc').scrollTop = 0; SFX.paper() }
function closeReceipt(){
  $('#rc').hidden = true;
  if ($('#rc').dataset.view){ resume(); return }
  s.receiptPending = false; save(); nextPopup();
}

/* ---------- bank ---------- */
let giveUpArm = false;
function bankerSVG(sad){
  return `<svg viewBox="0 0 96 140" aria-hidden="true"><path d="M6 140 Q6 92 48 88 Q90 92 90 140Z" fill="#2C3A5A" stroke="#1C2230" stroke-width="4"/><path d="M34 90 L48 122 L62 90Z" fill="#fff" stroke="#1C2230" stroke-width="3" stroke-linejoin="round"/><path d="M44 96 L52 96 L55 122 L48 131 L41 122Z" fill="#E23B36" stroke="#1C2230" stroke-width="2.5" stroke-linejoin="round"/><circle cx="48" cy="54" r="28" fill="#F2C9A0" stroke="#1C2230" stroke-width="4"/><path d="M21 48 Q22 22 48 22 Q74 22 75 48 Q68 34 48 34 Q28 34 21 48Z" fill="#9AA3AE" stroke="#1C2230" stroke-width="3" stroke-linejoin="round"/><circle cx="38" cy="54" r="7" fill="#fff" stroke="#1C2230" stroke-width="3"/><circle cx="58" cy="54" r="7" fill="#fff" stroke="#1C2230" stroke-width="3"/><path d="M45 54h6" stroke="#1C2230" stroke-width="3"/><circle cx="38" cy="55" r="2.5" fill="#1C2230"/><circle cx="58" cy="55" r="2.5" fill="#1C2230"/><path d="${sad?'M39 72 Q48 64 57 72':'M39 70 L57 70'}" stroke="#1C2230" stroke-width="3" fill="none" stroke-linecap="round"/></svg>`;
}
const overnightAmt = () => Math.ceil((-s.money + 800)/100)*100;
const loanDaily = a => Math.ceil(a*(1+LOAN_RATE)/LOAN_DAYS);
function renderBank(){
  const day = overnightAmt();
  $('#bankBody').innerHTML = `
    <div class="bank-head"><div class="bank-logo"><i>L</i>LANDBANK</div><div class="statement"><small>${t('balance')}</small><b>${eur(s.money)}</b></div></div>
    <div class="banker-row">${bankerSVG(false)}<div class="speech"><b>${t('bankWho').toUpperCase()}</b>${t('bankHello',{who:t('bankWho'), name:esc(s.name), m:eur(s.money)})}</div></div>
    <div class="offer"><h3>${t('loanTitle')}</h3><p>${t('loanText',{n:LOAN_DAYS, p:Math.round(LOAN_RATE*100)})}</p>
      <div class="acts">${LOAN_SIZES.map(a=>`<button class="btn go" data-act="loan" data-a="${a}" ${s.money + a < 500 ? 'disabled' : ''}>${t('loanBtn',{a:eur(a), r:eur(loanDaily(a))})}</button>`).join('')}</div></div>
    <div class="offer"><h3>${t('dayTitle')}</h3><p>${t('dayText',{a:eur(day), r:eur(Math.ceil(day*(1+DAY_FEE)))})}</p>
      <div class="acts"><button class="btn" data-act="dayloan">${t('dayBtn',{a:eur(day)})}</button></div></div>
    <p class="bank-note">${t('loanNote')}</p>
    <button class="giveup ${giveUpArm?'armed':''}" data-act="giveup">${giveUpArm ? t('giveUpSure') : t('giveUp')}</button>`;
}
function showBank(){ paused = true; hold = null; giveUpArm = false; renderBank(); $('#bank').hidden = false; $('#bank').scrollTop = 0; tone(659,.35,'triangle',.12); tone(523,.5,'triangle',.12,.3) }
function takeLoan(kind, a){
  if (kind === 'month'){ s.loan = {type:'month', amount:a, n:LOAN_DAYS, paid:0, daily:loanDaily(a)} }
  else { a = overnightAmt(); s.loan = {type:'day', amount:a, repay:Math.ceil(a*(1+DAY_FEE))} }
  s.money += a; s.today.loanIn = (s.today.loanIn||0) + a; s.bankPending = false; save();
  $('#bank').hidden = true; toast(t('loanTaken',{a:eur(a)})); SFX.cash();
  if (s.paperPending) showPaper(); else resume();
  render();
}
function gameOver(reason){
  paused = true; hold = null; s.over = true; s.bankPending = false;
  try { localStorage.removeItem('lacumexple-v1'); localStorage.removeItem('fillup-v1') } catch(e){}
  hasSave = false;
  $('#paper').hidden = true;
  $('#bankBody').innerHTML = `
    <p class="over-title">${t('overTitle')}</p>
    <div class="banker-row">${bankerSVG(true)}<div class="speech"><b>${t('bankWho').toUpperCase()}</b>${t('overText',{name:esc(s.name)})}</div></div>
    <div class="offer"><p style="color:var(--ink);font-weight:700">${t(reason)}</p>
      <div class="over-stats">
        <div class="stat"><span>${t('overDays')}</span><b>${s.day}</b></div>
        <div class="stat"><span>${t('overCars')}</span><b>${s.totals.cars}</b></div>
        <div class="stat"><span>${t('overSales')}</span><b style="font-size:15px">${eur(s.totals.sales)}</b></div></div></div>
    <button class="btn go mbtn" data-act="over-new">${t('newGame')}</button>
    <button class="btn alt mbtn" data-act="over-menu">${t('overMenu')}</button>`;
  $('#bank').hidden = false; $('#bank').scrollTop = 0;
  [392,330,262,196].forEach((f,i)=>tone(f,.4,'triangle',.13,i*.28));
}
function renderPaper(){
  const w = s.week; let [lead, ...rest] = w.news, L = newsT(lead);
  if (w.special === 'gang'){ L = [st('nw_gang_h'), st('nw_gang_t')]; rest = w.news.slice(0,2) }
  $('#paperBody').innerHTML = `<div class="masthead">${t('paperName')}</div>
    <div class="dateline"><span>${t('paperWeek',{w:w.n, d:s.day})}</span><span>${esc(s.name)}</span><span>${eur(1.2)}</span></div>
    <article class="lead"><h3>${L[0]}</h3><p>${L[1]}</p></article>
    <div class="subs">${rest.map(id=>{ const n = newsT(id); return `<article><h4>${n[0]}</h4><p>${n[1]}</p></article>` }).join('')}</div>
    <p class="tip">${t('paperTip')}</p>
    <button class="btn go mbtn" data-act="paper-close">${s.paperPending ? t('paperOpen') : t('paperBack')}</button>`;
}
function showPaper(){ paused = true; hold = null; renderPaper(); $('#paper').hidden = false; $('#paper').scrollTop = 0; SFX.paper() }
function closePaper(){ $('#paper').hidden = true; s.paperPending = false; save(); resume() }
function startNew(name){
  try { localStorage.removeItem('lacumexple-v1'); localStorage.removeItem('fillup-v1') } catch(e){}
  hasSave = false;
  s = fresh(); s.name = name || 'Lacumexple'; rollOffers(); rollApplicants(); newWeek(); pumps = []; queue = []; washQ = []; washCur = null; delete $('#app').dataset.tier; hold = null; cashAcc = 0; officeTab = 'stock';
  for (const k in keys) delete keys[k];
  $('#screens').scrollTo({left:0}); hideMenu(); openTut('new'); paused = true; render();
}

/* ================= FEEDBACK ================= */
function toast(msg, bad){
  const d = document.createElement('div'); d.className = 'toast' + (bad?' bad':''); d.textContent = msg;
  const box = $('#toasts'); box.appendChild(d); while (box.children.length > 3) box.firstChild.remove();
  setTimeout(()=>d.remove(), 2600);
}
function floatAt(scr, id, txt, bad){
  const el = document.getElementById(id), screen = $('#s'+scr), layer = $('#fl'+scr);
  if (!el || !layer) return;
  const r = el.getBoundingClientRect(), sr = screen.getBoundingClientRect();
  const f = document.createElement('div'); f.className = 'float' + (bad?' bad':''); f.textContent = txt;
  f.style.top = (r.top - sr.top + screen.scrollTop + 20) + 'px'; f.style.left = Math.max(8, r.left - sr.left + r.width*.4) + 'px';
  layer.appendChild(f); setTimeout(()=>f.remove(), 1000);
}
function shake(el){ el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake') }

/* ================= INPUT ================= */
document.addEventListener('click', e=>{
  const b = e.target.closest('[data-act]'); if (!b || b.disabled) return;
  const a = b.dataset.act;
  if (a !== 'fire') fireArm = null;
  if (a !== 'big') bigArm = null;
  if (a.startsWith('m-') || a==='otab' || a==='go' || a==='price' || a==='start') SFX.click();
  switch (a){
    case 'menu': save(); toast(t('saved')); showMenu(); return;
    case 'm-continue': hideMenu(); break;
    case 'm-new': menuView = hasSave ? 'confirm' : 'name'; renderMenu(); return;
    case 'm-newgo': menuView = 'name'; renderMenu(); return;
    case 'm-view': menuView = b.dataset.v; renderMenu(); return;
    case 'priv-ok': settings.privacySeen = true; saveSettings(); $('#privFirst').hidden = true; return;
    case 'm-cur': settings.currency = b.dataset.c; saveSettings(); applyStatic(); renderMenu(); render(); return;
    case 'm-lang': settings.lang = b.dataset.l; saveSettings(); applyStatic(); renderMenu(); render(); return;
    case 'm-sound': settings.sound = b.dataset.on === '1'; saveSettings(); renderMenu(); SFX.click(); return;
    case 'tut': tutGo(+b.dataset.d); return;
    case 'dlg-next': sceneNext(); return;
    case 'go-upg': { officeTab = 'upg'; const sc = $('#screens'); sc.scrollTo({left: 3*sc.clientWidth, behavior:'smooth'}); break }
    case 'dlg-choice': sceneChoice(+b.dataset.c); return;
    case 'tut-open': openTut('view'); return;
    case 'tut-close': $('#intro').hidden = true; return;
    case 'start': s.seen = true; $('#intro').hidden = true; paused = false; last = performance.now(); save(); if (s.paperPending) showPaper(); break;
    case 'paper-close': closePaper(); break;
    case 'rc-close': closeReceipt(); break;
    case 'payoff': payoffLoan(); return;
    case 'autoprice': s.autoPrice = s.autoPrice === false; if (s.autoPrice) anaAcc = 15; break;
    case 'autostock': s.autoStock = s.autoStock === false; if (s.autoStock) mgrAcc = 5; break;
    case 'rc-open': showReceipt(true); return;
    case 'loan': takeLoan('month', +b.dataset.a); return;
    case 'dayloan': takeLoan('day'); return;
    case 'giveup': if (!giveUpArm){ giveUpArm = true; renderBank(); return } gameOver('overQuit'); return;
    case 'over-new': $('#bank').hidden = true; showMenu(); menuView = 'name'; renderMenu(); return;
    case 'over-menu': $('#bank').hidden = true; showMenu(); return;
    case 'paper-open': showPaper(); return;
    case 'price': { const f = b.dataset.f; s.price[f] = Math.min(3.999, Math.max(.999, Math.round((s.price[f] + (+b.dataset.d)*priceStep())*1e5)/1e5)); break }
    case 'pump': { const i = +b.dataset.i; if (pumps[i] && !paused && !b.dataset.held){ pumpLiters(i, tapL(s.upg.nozzle)); SFX.pump() } delete b.dataset.held; break }
    case 'pick': if (!paused) pickItem(b.dataset.p, b); break;
    case 'charge': charge(); break;
    case 'otab': officeTab = b.dataset.tab; break;
    case 'fuel': buyFuel(b.dataset.f, false); break;
    case 'fuelfull': buyFuel(b.dataset.f, true); break;
    case 'box': buyBox(b.dataset.p); break;
    case 'deal': signDeal(b.dataset.id); break;
    case 'upg': buyUpg(b.dataset.id); break;
    case 'hire': hire(+b.dataset.id); break;
    case 'big': buyBig(b.dataset.id); break;
    case 'fire': fire(+b.dataset.id); break;
    case 'go': { const sc = $('#screens'); sc.scrollTo({left: +b.dataset.i * sc.clientWidth, behavior:'smooth'}); break }
  }
  render();
});
document.addEventListener('input', e=>{
  if (e.target.id === 'vol'){ settings.volume = +e.target.value; saveSettings() }
  if (e.target.id === 'stationName'){
    const v = e.target.value.trim();
    $('#namePreview').textContent = (v || 'Lacumexple').toUpperCase();
    $('#nameErr').hidden = true;
  }
});
document.addEventListener('change', e=>{ if (e.target.id === 'vol') SFX.cash() });
$('#screens').addEventListener('scroll', ()=>{
  const sc = $('#screens'), i = Math.round(sc.scrollLeft / sc.clientWidth);
  if (i !== screenIdx){ screenIdx = i; renderNav() }
}, {passive:true});
document.addEventListener('visibilitychange', save);
window.addEventListener('pagehide', save);
// hold-to-pump once the trigger upgrade is bought
$('#pumps').addEventListener('pointerdown', e=>{
  const b = e.target.closest('.lane'); if (!b || !s.upg.hold || paused) return;
  const i = +b.dataset.i, c = pumps[i]; if (!c || c.leaving) return;
  hold = {i, car:c.id, t0:performance.now()};
});
const endHold = ()=>{
  if (!hold) return;
  const lane = document.getElementById('lane'+hold.i);
  if (lane && performance.now() - hold.t0 > 250) lane.dataset.held = '1'; // long press shouldn't also count as a tap
  hold = null;
};
['pointerup','pointercancel','pointerleave'].forEach(ev=>$('#pumps').addEventListener(ev, endHold));
$('#pumps').addEventListener('contextmenu', e=>{ if (s.upg.hold) e.preventDefault() });

/* ================= START ================= */
applyStatic();
render();
showMenu();
function showPrivacyFirst(){
  const pv = PRIVACY[settings.lang] || PRIVACY.en;
  $('#privFirstBody').innerHTML = `<h2>${pv[0]}</h2>${privacyHTML()}<button class="btn go priv-ok" data-act="priv-ok">OK!</button>`;
  $('#privFirst').hidden = false;
}
if (!settings.privacySeen) showPrivacyFirst();
let last = performance.now();
setInterval(()=>{
  const now = performance.now(), dt = Math.min(.5, (now-last)/1000); last = now;
  if (paused || !s.seen) return;
  tick(dt);
}, 100);
setInterval(()=>{ if (!paused) save() }, 4000);
