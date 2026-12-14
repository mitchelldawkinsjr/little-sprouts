/**
 * Sprout Bowl: garden football, Sprouts (you) against the Beetles. A full game is two halves of
 * two minutes. On offense you pick a play, throw to a receiver, and steer the runner; on defense you
 * pick a defense and steer the gold YOU sprout. Interceptions are returned, and can go all the way.
 *
 * Questions (lib/sidecar-quiz.mjs): before each Sprouts drive, a question card. A right answer gives
 * the golden ball: the next Sprouts pass is a sure catch. The clock is stopped while the card is up.
 * Inside Little Sprouts the host sends this learner's questions and grades them; in Arcade and on
 * this page on its own, the card asks a simple counting, color, or shape question made here.
 *
 * The box score for the 1v1 card at the end is kept in stats.mjs.
 */
import { makeQuiz } from '../../lib/sidecar-quiz.mjs';
import { localQuestion } from '../roll/quiz.mjs?v=roll1';
import { betterSide, makeStats, mirrorStats, recordCatch, recordKnock, recordPick, recordPlay, recordReturn, recordThrow, statRows, youLine } from './stats.mjs?v=2';
import {
  FRIEND_VERSION, freshEvents, makeBowlFriends, makeEventLog, packBowlInput, packBowlOver, packBowlPick, packBowlSnapshot,
  readBowlInput, readBowlOver, readBowlPick, readBowlSnapshot, readBowlStart, roomCode,
} from './friends.mjs?v=1';

let localIndex = 0;
const quiz = makeQuiz({
  local() {
    const q = localQuestion(Math.random, localIndex++);
    q.prompt = q.prompt.replace(/ Roll to that answer\.$/, '').replace(/^Roll to (.*?)\.$/, 'Which one is $1?');
    return q;
  },
});
// Learning play: the host sent this learner's first question. Arcade and this page on its own: false.
let learning = false;
const reduced = !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const FONT = 'ui-rounded,"SF Pro Rounded",system-ui,-apple-system,"Segoe UI",sans-serif';
const FW=53.3,cv=document.getElementById('cv'),ctx=cv.getContext('2d');
const $=id=>document.getElementById(id);
const RC=['#ffc93c','#7fe3ff','#ff9ad5'],HALF=120;
const PLAYS=[
 {n:'Slants',r:[[[0,2],[6,7],[13,12]],[[0,3],[-5,8],[-10,13]],[[0,2],[-6,7],[-13,12]]]},
 {n:'Deep bomb',r:[[[0,26],[3,44]],[[0,5],[-2,9]],[[0,26],[-3,44]]]},
 {n:'Curls',r:[[[0,12],[1,10]],[[0,6],[8,6]],[[0,12],[-1,10]]]},
 {n:'Post corner',r:[[[0,10],[9,22],[12,34]],[[0,8],[6,16],[8,28]],[[0,4],[-14,5]]]},
 {n:'Screen',r:[[[0,16],[0,30]],[[3,-3],[7,-3],[7,24]],[[0,16],[-2,30]]]},
 {n:'Outs',r:[[[0,7],[-6,7]],[[0,12],[0,26]],[[0,7],[6,7]]]},
 {n:'Flood',r:[[[0,6],[18,9]],[[0,14],[8,18]],[[0,20],[3,34]]]},
 {n:'Mesh',r:[[[0,3],[22,5]],[[0,10],[-2,22]],[[0,4],[-22,6]]]}
];
const DEFS=[
 {id:'man',n:'Stick tight',d:'Every sprout guards a beetle',db:'Every beetle guards a sprout',k:[.88,.99],me:7,rd:2.0},
 {id:'blitz',n:'Blitz',d:'You rush the beetle QB',db:'You rush the sprout QB',k:[.76,.9],me:1.6,rd:1.0},
 {id:'deep',n:'Stop the bomb',d:'Your sprouts guard deep',db:'Your beetles guard deep',k:[.82,.95],me:12,rd:2.2,deep:1}
];
const RX=[7,36,46];
let W=0,H=0,sc=1,dpr=1,cam=35,last=0,ac=null,muted=false;
let ST=makeStats();
// wall: game time that stops while paused (the flow's waits run on it). golden: the next Sprouts pass
// is a sure catch. newDrive: the Sprouts just got the ball, so the next play pick asks a question first.
const S={game:0,wall:0,paused:false,golden:false,newDrive:false,catchY:null,sp:0,be:0,half:1,clock:HALF,poss:'s',down:1,los:25,fd:35,mode:'start',t:0,th:0,play:null,call:null,rcv:[],def:[],ol:[],dl:[],qb:null,me:null,meT:null,ball:null,car:null,steer:null,drag:null,keys:{},floats:[],conf:[],parts:[],tipThrow:true,tipRun:true,tipDef:true,
 // Friend games: foe is the beetle the friend steers; pk counts the play picks; hp and gpk are this
 // pick's choices (host, guest); gIn is the friend's latest controls and gTh their throw count.
 foe:null,pk:0,hp:null,gpk:null,gIn:null,gTh:0};
const dirOf=t=>t==='s'?1:-1,other=t=>t==='s'?'b':'s';
// Play with a friend on another device. FRIEND: a friend game is on. GUEST: this screen is the friend's,
// which plays the Beetles and draws the host's snapshots. VIEW is this screen's team, and FL turns the
// field half a circle so the Beetles also drive up the screen.
let FRIEND=false,GUEST=false,VIEW='s',FL=false;
const NAME={s:'Sprouts',b:'Beetles'},ONE={s:'sprout',b:'beetle'};
const ballOf=t=>t===VIEW?'Your ball':NAME[t]+'\' ball';

/* ---------- audio ---------- */
function tone(f,d,type='square',v=.05,f2){if(muted)return;try{ac=ac||new (window.AudioContext||window.webkitAudioContext)();const o=ac.createOscillator(),g=ac.createGain(),t=ac.currentTime;o.type=type;o.frequency.setValueAtTime(f,t);if(f2)o.frequency.exponentialRampToValueAtTime(f2,t+d);g.gain.setValueAtTime(v,t);g.gain.exponentialRampToValueAtTime(.0001,t+d);o.connect(g).connect(ac.destination);o.start(t);o.stop(t+d)}catch(e){}}
const sfx={hike:()=>tone(180,.12,'square',.06,120),throw:()=>tone(500,.25,'triangle',.06,900),catch:()=>{tone(660,.08,'square',.05);setTimeout(()=>tone(880,.1,'square',.05),70)},bad:()=>tone(220,.35,'sawtooth',.04,110),whistle:()=>tone(2200,.35,'sine',.04,2400),td:()=>[523,659,784,1046].forEach((f,i)=>setTimeout(()=>tone(f,.18,'square',.05),i*120)),spin:()=>tone(300,.25,'triangle',.06,900),juke:()=>tone(900,.15,'triangle',.06,400),hit:()=>tone(120,.15,'square',.06,70),kick:()=>tone(140,.2,'square',.07,300)};
$('mute').onclick=()=>{muted=!muted;$('mute').textContent=muted?'Sound off':'Sound on'};

/* ---------- helpers ---------- */
const rnd=(a,b)=>a+Math.random()*(b-a),cl=(v,a,b)=>Math.max(a,Math.min(b,v)),dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
function fmt(s){s=Math.max(0,Math.ceil(s));return Math.floor(s/60)+':'+String(s%60).padStart(2,'0')}
function spot(y,team){y=Math.round(y);const own=team==='s'?y:100-y;if(own===50)return 'midfield';return own<50?'own '+own:'their '+(100-own)}
function ord(n){return ['1st','2nd','3rd','4th'][n-1]}
const togo=()=>{const g=S.poss==='s'?S.fd>=100:S.fd<=0;return g?'Goal':Math.max(1,Math.round(Math.abs(S.fd-S.los)))};
function hud(){$('sS').textContent=S.sp;$('sB').textContent=S.be;$('clock').textContent=fmt(S.clock);$('clock').classList.toggle('low',S.clock<=20);
 $('tS').classList.toggle('pos',S.poss==='s');$('tB').classList.toggle('pos',S.poss==='b');
 $('dd').textContent=(S.half===1?'1st half':'2nd half')+' · '+ballOf(S.poss)+' · '+ord(S.down)+' & '+togo()+' on '+spot(S.los,S.poss);
 if(S.golden&&S.poss==='s'){const g=document.createElement('span');g.className='gold';g.textContent=' · 🏈 Golden ball';$('dd').append(g)}}
function banner(txt,sub,ms=1400){const b=$('banner');b.innerHTML='';b.append(txt);if(sub){const s=document.createElement('small');s.textContent=sub;b.append(s)}b.classList.add('on');clearTimeout(b._t);if(ms)b._t=setTimeout(()=>b.classList.remove('on'),ms)}
function float(x,y,txt,c='#fff'){S.floats.push({x,y,txt,c,t:0})}
function part(x,y,k,n){for(let i=0;i<n;i++){const a=Math.random()*6.28,s=k==='leaf'?rnd(4,7):rnd(1,3);S.parts.push({x,y,vx:Math.cos(a)*s,vy:Math.sin(a)*s,k,t:0,life:k==='leaf'?.7:.6,r:rnd(.3,.6),rot:a})}}

/* ---------- sizing ---------- */
function resize(){const w=Math.min(innerWidth-16,480);$('game').style.width=w+'px';const top=$('game').getBoundingClientRect().top+$('hud').offsetHeight;
 const h=cl(innerHeight-top-40,380,w*1.55);dpr=Math.min(devicePixelRatio||1,2);W=w;H=h;cv.width=w*dpr;cv.height=h*dpr;cv.style.height=h+'px';sc=W/FW;ctx.setTransform(dpr,0,0,dpr,0,0)}
addEventListener('resize',resize);

/* ---------- formation ---------- */
function route(x0,y0,offs,dir){const pts=[[x0,y0],...offs.map(o=>[cl(x0+o[0],1.5,FW-1.5),y0+o[1]*dir])];const len=[0];for(let i=1;i<pts.length;i++)len.push(len[i-1]+Math.hypot(pts[i][0]-pts[i-1][0],pts[i][1]-pts[i-1][1]));return{pts,len}}
function posAt(r,t){const d=Math.max(0,t)*r.spd,{pts,len}=r.rt;if(d>=len[len.length-1]){const p=pts[pts.length-1];return{x:p[0],y:p[1]}}
 for(let i=1;i<pts.length;i++)if(d<=len[i]){const k=(d-len[i-1])/(len[i]-len[i-1]||1);return{x:pts[i-1][0]+(pts[i][0]-pts[i-1][0])*k,y:pts[i-1][1]+(pts[i][1]-pts[i-1][1])*k}}}
function setup(play,call){const L=S.los,O=S.poss,D=other(O),dir=dirOf(O),ai=O==='b';S.play=play;S.call=call;S.ball=null;S.car=null;S.steer=null;S.drag=null;S.meT=null;S.me=null;S.foe=null;S.gIn=null;
 // In a friend game a person called both sides, so the call counts either way, and both sides get the same speeds.
 const called=ai||FRIEND,spd=(a,b,c,d)=>FRIEND?rnd((a+c)/2,(b+d)/2):ai?rnd(a,b):rnd(c,d);
 S.qb={x:FW/2,y:L-5*dir,team:O,qb:1};
 S.rcv=play.r.map((offs,i)=>{const r={x:RX[i],y:L-.6*dir,team:O,i,spd:rnd(7.9,8.5),vx:0,vy:0};r.rt=route(r.x,r.y,offs,dir);return r});
 const k=called?call.k:[.76,.97];
 S.def=S.rcv.map(r=>({x:cl(r.x+(r.x<FW/2?1.6:-1.6)+rnd(-1,1),1,FW-1),y:L+dir*rnd(5,8)+(called&&call.deep?dir*2:0),team:D,cov:r,k:rnd(k[0],k[1]),react:rnd(.25,.5),vx:0,vy:0,ps:spd(6.2,6.9,7,7.8)}));
 S.def.push({x:FW/2+rnd(-4,4),y:L+dir*(rnd(14,17)+(called&&call.deep?5:0)),team:D,saf:1,vx:0,vy:0,ps:spd(6.4,7,7.2,7.9)});
 S.def.push({x:FW/2+rnd(-3,3),y:L+dir*1.2,team:D,rush:1,vx:0,vy:0,ps:spd(6,6.6,6.6,7.4),rd:called?call.rd:2.1});
 S.ol=[-5,-2.5,0,2.5,5].map(d=>({x:FW/2+d,y:L-dir,team:O}));S.dl=[-3.75,-1.25,1.25,3.75].map(d=>({x:FW/2+d,y:L+dir,team:D}));
 if(ai){S.me={x:FW/2+(call.id==='blitz'?4:0),y:L+dir*call.me,team:'s',me:1,vx:0,vy:0};S.aiThrow=rnd(1.5,2.8)*(call.id==='blitz'?.7:1)}
 // The friend's beetle lines up the way the gold sprout does on the other side.
 else if(FRIEND)S.foe={x:FW/2-(call.id==='blitz'?4:0),y:L+dir*call.me,team:'b',me:1,vx:0,vy:0}}

/* ---------- flow ---------- */
function clearPick(){$('pick').classList.remove('on')}
function addCard(c,label,sub,fn,id,drawFn){const b=document.createElement('button');b.className='pc';b.type='button';if(id)b.id=id;if(drawFn){const m=document.createElement('canvas');m.width=180;m.height=120;drawFn(m);b.append(m)}b.append(label);if(sub){const s=document.createElement('small');s.textContent=sub;b.append(s)}b.onclick=fn;c.append(b)}
async function showPick(){hud();if(S.clock<=0)return endHalf();
 S.play=null;setup(PLAYS[0],DEFS[0]);S.rcv=[];S.def=[];S.me=null;S.foe=null;
 // Friend games have no questions.
 if(S.poss==='s'&&S.newDrive){S.newDrive=false;if(!FRIEND&&!await driveQuestion())return}
 S.mode='pick';S.pk=(S.pk+1)%10000;S.hp=null;S.gpk=null;
 const c=$('cards');c.innerHTML='';
 if(S.poss==='s'){$('pickT').textContent='Pick a play';
  [...PLAYS].sort(()=>Math.random()-.5).slice(0,3).forEach(p=>addCard(c,p.n,null,()=>FRIEND?hostPicks(p):choose(p),null,m=>mini(m,p)));
  const k=fourth('s');if(k&&k.fg)addCard(c,'Kick a field goal · '+k.d+' yards · '+Math.round(k.pr*100)+'%',null,()=>kick('s',k.d,k.pr),'fg');
  else if(k)addCard(c,'Punt it away',null,()=>punt('s'),'fg')}
 else{
  // Against the computer the Beetles choose on 4th down; a friend chooses on their own screen.
  if(S.down===4&&!FRIEND){clearPick();return beetles4th()}
  $('pickT').textContent='Pick your defense';
  DEFS.forEach(d=>addCard(c,d.n,d.d,()=>FRIEND?hostPicks(d):choose(PLAYS[Math.floor(Math.random()*PLAYS.length)],d)))}
 $('pick').classList.add('on');setTimeout(()=>c.querySelector('button')?.focus({preventScroll:true}),50)}
/* A new Sprouts drive starts with a question. The clock does not run while the card is up
   (it only runs in live play). A right answer gives the golden ball: the next pass is a sure catch.
   Resolves false when the game moved on meanwhile (Play again). */
async function driveQuestion(){S.mode='quiz';clearPick();resetInputs();const game=S.game;
 await quiz.ask({title:'🏈 Golden ball',note:'Answer right for a sure catch on your next pass.',cheer:'Yes! Golden ball!'});
 if(S.game!==game||S.mode!=='quiz')return false;
 if(!S.golden){S.golden=true;hud();sfx.catch();banner('Golden ball!','Your next pass is a sure catch',1300)}
 await new Promise(r=>later(r,900));return S.game===game&&S.mode==='quiz'}
// flip: the friend's screen sees the field turned round, so the card shows the routes that way too.
function mini(m,p,flip=false){const g=m.getContext('2d'),k=m.width/FW,oy=m.height-24,mx=x=>(flip?FW-x:x)*k;g.fillStyle='#3c8f45';g.fillRect(0,0,m.width,m.height);g.strokeStyle='#ffffff55';g.lineWidth=2;g.beginPath();g.moveTo(0,oy);g.lineTo(m.width,oy);g.stroke();
 p.r.forEach((offs,i)=>{const r=route(RX[i],0,offs,1);g.strokeStyle=RC[i];g.lineWidth=4;g.lineJoin='round';g.beginPath();r.pts.forEach(([x,y],j)=>{const X=mx(x),Y=oy-y*2.1;j?g.lineTo(X,Y):g.moveTo(X,Y)});g.stroke();
  const [ex,ey]=r.pts[r.pts.length-1],[px,py]=r.pts[r.pts.length-2],a=Math.atan2(-(ey-py)*2.1,mx(ex)-mx(px));g.fillStyle=RC[i];g.beginPath();g.moveTo(mx(ex)+Math.cos(a)*7,oy-ey*2.1+Math.sin(a)*7);g.lineTo(mx(ex)+Math.cos(a+2.4)*7,oy-ey*2.1+Math.sin(a+2.4)*7);g.lineTo(mx(ex)+Math.cos(a-2.4)*7,oy-ey*2.1+Math.sin(a-2.4)*7);g.fill();
  g.beginPath();g.arc(mx(RX[i]),oy,6,0,7);g.fill()})}
function choose(p,call){if(S.mode!=='pick')return;clearPick();cv.focus({preventScroll:true});setup(p,call||DEFS[0]);S.mode='set';say({k:'set',team:S.poss});
 later(()=>{if(S.mode!=='set')return;say({k:'hike'});S.mode='live';S.th=S.t},FRIEND?1100:S.poss==='b'&&S.tipDef?1300:700)}
/* 4th down (or the last seconds of a half): a field goal in range, else a punt on 4th down. Null: just a play. */
function fourth(team){if(S.down!==4&&S.clock>12)return null;const own=team==='s'?S.los:100-S.los;
 if(own>=58){const d=Math.round(100-own+17),pr=cl(1.06-(d-18)/42,.25,.97);return{fg:1,d,pr}}
 return S.down===4?{punt:1}:null}
/* Friend game, host: this screen picked; the play starts once the friend has picked too. */
function hostPicks(x){if(S.mode!=='pick'||S.hp)return;S.hp=x;$('pickT').textContent='Waiting for your friend…';$('cards').querySelectorAll('button').forEach(b=>{b.disabled=true});tryGo()}
function tryGo(){if(S.mode!=='pick'||!S.hp||!S.gpk)return;if(S.poss==='s')choose(S.hp,DEFS[S.gpk.i]);else choose(PLAYS[S.gpk.i],S.hp)}
/* The friend's pick (checked in friends.mjs): their defense, or their play, kick or punt when the Beetles have the ball. */
function guestPicked(g){if(!FRIEND||GUEST||S.mode!=='pick'||g.n!==S.pk||S.gpk)return;
 if(S.poss==='s'){if(g.kind==='defense'){S.gpk=g;tryGo()}return}
 const k=fourth('b');
 if(g.kind==='play'){S.gpk=g;tryGo()}
 else if(g.kind==='kick'&&k&&k.fg)kick('b',k.d,k.pr);
 else if(g.kind==='punt'&&k&&k.punt)punt('b')}
function kick(team,d,pr){clearPick();S.mode='dead';S.clock=Math.max(0,S.clock-4);const ok=Math.random()<pr;
 if(ok){team==='s'?S.sp+=3:S.be+=3;say({k:'kick',team,ok,d});hud();later(()=>kickoff(other(team)),1600)}
 else{say({k:'kick',team,ok,d});hud();later(()=>{change(other(team),S.los);showPick()},1600)}}
function punt(team){clearPick();S.mode='dead';S.clock=Math.max(0,S.clock-6);const dir=dirOf(team);let y=S.los+dir*rnd(34,44);
 const tb=y>=100||y<=0;if(tb)y=team==='s'?80:20;say({k:'punt',team,tb});
 later(()=>{change(other(team),y);showPick()},1500)}
function beetles4th(){const d=Math.round(S.los+17),tg=togo();S.mode='dead';
 if(S.los<=38){const pr=cl(1.06-(d-18)/42,.25,.95);banner('Beetles try a kick',d+' yards',900);later(()=>kick('b',d,pr),1000)}
 else if(tg!=='Goal'&&tg<=2&&S.los<=60){banner('Beetles go for it!','4th & '+tg,1200);later(()=>{S.mode='pick';const c=$('cards');c.innerHTML='';$('pickT').textContent='Stop them! Pick your defense';DEFS.forEach(df=>addCard(c,df.n,df.d,()=>choose(PLAYS[Math.floor(Math.random()*PLAYS.length)],df)));$('pick').classList.add('on')},1300)}
 else{banner('Beetles punt',null,900);later(()=>punt('b'),1000)}}
function change(team,y){S.poss=team;S.newDrive=team==='s';S.down=1;S.los=cl(y,1,99);S.fd=team==='s'?Math.min(S.los+10,100):Math.max(S.los-10,0);hud()}
function kickoff(recv){S.mode='dead';hud();if(S.clock<=0)return endHalf();change(recv,recv==='s'?25:75);say({k:'kickoff',team:recv});later(showPick,1400)}
/* A play is over. who made it: 0 the computer, 1 the gold sprout, 2 the friend's beetle. why is 1 when an
   incomplete pass was overthrown. The banner's words come from sayEnd(), seen from each screen's side. */
function endPlay(kind,y,who=0,why=0){if(S.mode==='dead')return;S.mode='dead';
 const O=S.poss,D=other(O),dir=dirOf(O),you=who===1?true:who===2?'friend':false,gain=Math.round(dir*(y-S.los));let runoff=6,next=null,res='none';
 if(S.intRet)recordReturn(ST,{team:O,kind,you});
 else recordPlay(ST,{team:O,kind,los:S.los,endY:y,catchY:S.catchY,you});
 if(S.intRet){S.intRet=false;let at=0;if(kind==='td'){O==='s'?S.sp+=7:S.be+=7;res='pick6';next=()=>kickoff(D)}
  else{let yy=y;if(yy<=0||yy>=100)yy=O==='s'?20:80;change(O,yy);res='return';at=yy;next=showPick}
  say({k:'end',team:O,kind,who,gain,res,why,y:at});hud();later(()=>{if(S.clock<=0&&kind!=='td')return endHalf();next()},1350);return}
 if(kind==='td'){O==='s'?S.sp+=7:S.be+=7;runoff=0;res='td';next=()=>kickoff(D)}
 else if(kind==='int'){runoff=0;let yy=y;if(yy>=100||yy<=0)yy=D==='s'?20:80;next=()=>{change(D,yy);showPick()}}
 else{if(kind==='inc'){runoff=0;y=S.los}
  if(dir*y<=dir*(O==='s'?0:100)){D==='s'?S.sp+=2:S.be+=2;res='safety';next=()=>kickoff(D)}
  else if(dir*(y-S.fd)>=0){S.down=1;S.los=y;S.fd=O==='s'?Math.min(y+10,100):Math.max(y-10,0);res='first'}
  else{S.down++;S.los=y;if(S.down>4){res='downs';next=()=>{change(D,y);showPick()}}}}
 S.clock=Math.max(0,S.clock-runoff);say({k:'end',team:O,kind,who,gain,res,why,y:0});hud();
 later(()=>{if(S.clock<=0&&kind!=='td')return endHalf();next?next():showPick()},1350)}
function endHalf(){S.mode='dead';clearPick();if(S.half===1){if(FRIEND)log.push({k:'half'},performance.now());card('Halftime','Sprouts '+S.sp+', Beetles '+S.be+'. The Beetles get the ball to start the second half.','Start 2nd half',()=>{S.half=2;S.clock=HALF;kickoff('b')})}else over()}
function over(){S.mode='over';hud();resetInputs();
 // Both screens build the card from the host's numbers: the host sends them all with the final score.
 if(FRIEND&&!GUEST)friend.send('over',packBowlOver([S.sp,S.be],ST));
 const mine=VIEW==='s'?S.sp:S.be,theirs=VIEW==='s'?S.be:S.sp,w=mine>theirs,t=S.sp===S.be;if(w){sfx.td();confetti()}
 statCard(S.sp>S.be?'Sprouts win!':t?'Tie game!':VIEW==='b'?'Beetles win!':'Beetles win',(w?'What a game!':t?'So close.':'Good try.'))}
function reset(){S.game++;timers.length=0;ST=makeStats();Object.assign(S,{sp:0,be:0,half:1,clock:HALF,golden:false,newDrive:false,catchY:null,intRet:false,floats:[],conf:[],parts:[]});kickoff('s')}
function el(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e}
function button(text,fn,cls='btn'){const B=el('button',cls,text);B.type='button';B.onclick=()=>{$('card').classList.remove('on');tone(1,.01);fn()};return B}
function showCard(b,first){$('card').classList.add('on');$('card').scrollTop=0;setTimeout(()=>first.focus({preventScroll:true}),50)}
function card(h,p,btn,fn,list){const b=$('box');b.className='box';b.innerHTML='';const H2=el('h2','',h);H2.id='box-title';b.append(H2,el('p','',p));
 if(list){const ol=el('ol');list.forEach(t=>ol.append(el('li','',t)));b.append(ol)}
 const B=button(btn,fn);b.append(B);showCard(b,B)}
/* The 1v1 card at the end: the final score, then You against the other team, row by row. You are the
   Sprouts, or the Beetles on a friend's screen in a friend game: the same numbers, turned round. */
function statCard(h,cheer){const b=$('box');b.className='box final';b.innerHTML='';const H2=el('h2','',h);H2.id='box-title';b.append(H2);
 const me=VIEW,them=other(VIEW),pts={s:S.sp,b:S.be},icon={s:'🌱',b:'🪲'},st=VIEW==='s'?ST:mirrorStats(ST);
 const score=el('div','score');score.setAttribute('aria-label','Final score: Sprouts '+S.sp+', Beetles '+S.be);
 const side=(cls,n,name)=>{const d=el('div','side '+cls);d.append(el('b','',String(n)),el('span','',name));return d};
 score.append(side('you t-'+me,pts[me],icon[me]+' You'),el('span','vs','vs'),side('them t-'+them,pts[them],icon[them]+' '+NAME[them]));b.append(score);
 b.append(el('p','',cheer+' Final: Sprouts '+S.sp+', Beetles '+S.be+'.'));
 const mine=youLine(st);if(mine)b.append(el('p','mine',(VIEW==='s'?'Your gold sprout: ':'Your beetle: ')+mine));
 const table=el('table','stats');const cap=el('caption','',`You vs ${NAME[them]}`);cap.style.cssText='font-weight:800;font-size:18px;padding-bottom:2px';table.append(cap);
 const head=el('thead');const hr=el('tr');hr.append(el('th','','You'),el('th','',''),el('th','',NAME[them]));head.append(hr);table.append(head);
 const body=el('tbody');
 for(const row of statRows(st,{s:pts[me],b:pts[them]})){const tr=el('tr');
  if(row.section){tr.className='sec';const th=el('th','',row.section);th.colSpan=3;th.scope='colgroup';tr.append(th);body.append(tr);continue}
  const best=betterSide(row),label=el('th','',row.label);label.scope='row';if(row.hint)label.append(el('span','hint',row.hint));
  tr.append(el('td','you'+(best==='you'?' best':''),String(row.you)),label,el('td','them'+(best==='them'?' best':''),String(row.them)));body.append(tr)}
 table.append(body);b.append(table);
 const actions=el('div','actions');let first;
 if(FRIEND){first=button('Play again',friendPanel);actions.append(first)}
 else if(learning){first=el('button','btn','See my stars');first.type='button';first.onclick=()=>{first.disabled=true;quiz.finish('Sprouts '+S.sp+' to Beetles '+S.be)};actions.append(first,button('Play again',reset,'btn soft'))}
 else{first=button('Play again',reset);actions.append(first)}
 b.append(actions);showCard(b,first)}

/* ---------- throwing ---------- */
// The players a person steers: the gold sprout, and in a friend game the friend's beetle (one per play).
const steered=()=>[S.me,S.foe].filter(Boolean),whoOf=p=>p===S.me?1:p===S.foe?2:0;
const defenders=()=>[...S.def,...steered()];
const everyone=()=>[...S.def,...S.dl,...S.rcv,...S.ol,S.qb,S.me,S.foe].filter(Boolean);
const chasers=c=>everyone().filter(p=>p.team!==c.team&&!p.me);
function throwTo(r){if(S.mode!=='live')return;const lt=S.t-S.th;let T=.4,P;for(let i=0;i<4;i++){P=posAt(r,lt+T);T=Math.hypot(P.x-S.qb.x,P.y-S.qb.y)/21+.12}
 S.ball={x0:S.qb.x,y0:S.qb.y,x1:P.x,y1:P.y,T,t:0,r,x:S.qb.x,y:S.qb.y,h:0};S.mode='air';say({k:'throw',team:S.poss,r:r.i});recordThrow(ST,S.poss);
 if(S.poss==='s'&&S.golden){S.ball.golden=true;S.golden=false;hud()}
 S.def.forEach(d=>{if(!d.rush&&Math.hypot(d.x-P.x,d.y-P.y)<9)d.ballHawk={x:P.x,y:P.y,at:S.t+rnd(.15,.4)}})}
function land(){const r=S.ball.r,ds=defenders(),sep=Math.min(...ds.map(d=>dist(d,r))),miss=Math.hypot(S.ball.x1-r.x,S.ball.y1-r.y);let pc,pi;
 if(miss>3){pc=0;pi=0}else if(sep>2.6){pc=.97;pi=0}else if(sep>1.6){pc=.82;pi=.03}else if(sep>.9){pc=.5;pi=.12}else{pc=.25;pi=.25}
 const h=steered().find(p=>p.team!==S.poss);if(h&&dist(h,r)<1.6){pc=.4;pi=.35}
 const golden=S.ball.golden;if(golden){pc=1;pi=0}
 const x=Math.random();
 if(x<pc){S.mode='run';S.car=r;S.ct=S.t;S.catchY=r.y;recordCatch(ST,S.poss);r.vx=0;r.vy=6*dirOf(S.poss);S.ball=null;say({k:'catch',team:S.poss,r:r.i,how:golden?2:sep>2.6?1:0});everyone().forEach(d=>{d.ballHawk=null;d.tried=false;d.stun=0;d.whiff=null})}
 else if(x<pc+pi)intercept(ds.reduce((a,b)=>dist(a,r)<dist(b,r)?a:b))
 else{const knock=miss<=3&&h&&dist(h,r)<2.5;if(knock)recordKnock(ST,h===S.foe?'friend':true);endPlay('inc',S.los,knock?whoOf(h):0,miss>3?1:0)}}

function intercept(d){recordPick(ST,S.poss,d===S.me?true:d===S.foe?'friend':false);S.poss=d.team;S.intRet=true;S.mode='run';S.car=d;S.ct=S.t;S.ball=null;S.steer=null;S.drag=null;S.meT=null;d.vx=0;d.vy=5*dirOf(d.team);d.fx=null;
 everyone().forEach(p=>{p.ballHawk=null;p.tried=false;p.stun=0;p.whiff=null;if(p!==d){p.ps=null}});say({k:'int',team:d.team,who:whoOf(d)})}
/* ---------- moves: spin and juke ---------- */
function breakTackle(c,d){const dir=dirOf(S.poss);d.tried=true;d.stun=S.t+1.1;
 const dx=c.x-d.x||rnd(-1,1);d.whiff={t0:S.t,side:Math.sign(dx)};d.vx=dx*2.2+rnd(-1,1);d.vy=(c.y-d.y)*2.2+c.vy*.6;
 if(Math.random()<.5){c.fx={k:'spin',t0:S.t};say({k:'move',spin:true})}
 else{const side=-Math.sign(dx)||1;c.fx={k:'juke',t0:S.t,side};c.x=cl(c.x+side*.6,1,FW-1);say({k:'move',spin:false})}
 c.trail=[];later(()=>part(d.x,d.y-.4,'dust',8),180)}

/* ---------- update ---------- */
function steerTo(o,tx,ty,spd,acc,dt,full){const dx=tx-o.x,dy=ty-o.y,dd=Math.hypot(dx,dy)||1,v=full?spd:Math.min(spd,dd*3);o.vx+=(dx/dd*v-o.vx)*Math.min(1,dt*acc);o.vy+=(dy/dd*v-o.vy)*Math.min(1,dt*acc);o.x+=o.vx*dt;o.y+=o.vy*dt}
// A steered player runs with the keys, or to the spot that was tapped, or glides to a stop.
function steerMe(m,kx,ky,aim,dt){if(kx||ky)steerTo(m,m.x+kx*5,m.y+ky*5,8.4,10,dt,1);else if(aim){if(Math.hypot(aim.x-m.x,aim.y-m.y)>.3)steerTo(m,aim.x,aim.y,8.4,10,dt)}else{m.vx*=.85;m.vy*=.85;m.x+=m.vx*dt;m.y+=m.vy*dt}
 m.x=cl(m.x,.8,FW-.8)}
function moveMe(dt){const m=S.me;if(!m)return;const kx=(S.keys.r?1:0)-(S.keys.l?1:0),ky=(S.keys.u?1:0)-(S.keys.d?1:0);if(kx||ky)S.meT=null;steerMe(m,kx,ky,S.meT,dt)}
// The friend's beetle, with the same rules, from the friend's latest controls.
function moveFoe(dt){const m=S.foe,g=S.gIn;if(!m)return;steerMe(m,g?g.kx:0,g?g.ky:0,g&&g.aim?{x:g.mx,y:g.my}:null,dt)}
function update(dt){S.t+=dt;const live=S.mode==='live'||S.mode==='air'||S.mode==='run';
 if(live){S.clock=Math.max(0,S.clock-dt);if(Math.floor(S.clock)!==S._lc){S._lc=Math.floor(S.clock);hud()}}
 const lt=S.t-S.th,O=S.poss,dir=dirOf(O),L=S.los;
 if(live&&S.car!==S.me)moveMe(dt);
 if(live&&S.foe&&S.car!==S.foe)moveFoe(dt);
 if(S.mode==='live'||S.mode==='air'){
  S.rcv.forEach(r=>{const p=posAt(r,lt);r.vx=(p.x-r.x)/dt;r.vy=(p.y-r.y)/dt;r.x=p.x;r.y=p.y});
  for(const d of S.def){
   if(d.rush){if(lt>d.rd)steerTo(d,S.qb.x,S.qb.y,2.5+(lt-d.rd)*.6,4,dt);if(S.mode==='live'&&dist(d,S.qb)<1.1)return endPlay('sack',S.qb.y);continue}
   if(d.ballHawk&&S.t>d.ballHawk.at){steerTo(d,d.ballHawk.x,d.ballHawk.y,7.6,6,dt);continue}
   if(d.saf){const deep=S.rcv.reduce((a,b)=>dir*(b.y-a.y)>0?b:a);const far=dir*(deep.y-L)>11;steerTo(d,far?deep.x:FW/2+(deep.x-FW/2)*.3,far?deep.y+dir*2.5:L+dir*15,6.6,3,dt);continue}
   if(lt<d.react)continue;const r=d.cov;steerTo(d,r.x+r.vx*.3,r.y+r.vy*.3+.4*dir,r.spd*d.k,4,dt)}
  if(S.mode==='live')for(const h of steered())if(h.team!==O&&dist(h,S.qb)<1.2)return endPlay('sack',S.qb.y,whoOf(h));
  // A friend throws for the Beetles themselves; the computer throws otherwise.
  if(S.mode==='live'&&O==='b'&&!FRIEND&&lt>S.aiThrow){const best=S.rcv.map(r=>({r,s:Math.min(...defenders().map(d=>dist(d,r)))+rnd(0,1.4)+dir*(r.y-L)*.03})).sort((a,b)=>b.s-a.s)[0];throwTo(best.r)}
  if(S.mode==='live'&&lt>6.5){const d=S.def.find(d=>d.rush);d.x=S.qb.x;d.y=S.qb.y+.5*dir}
 }
 if(S.mode==='air'){const b=S.ball;b.t+=dt;const k=Math.min(1,b.t/b.T);b.x=b.x0+(b.x1-b.x0)*k;b.y=b.y0+(b.y1-b.y0)*k;b.h=4*Math.hypot(b.x1-b.x0,b.y1-b.y0)*.09*k*(1-k);if(k>=1)land()}
 if(S.mode==='run'){const c=S.car,ct=S.t-S.ct;let tvx=0;
  if(O==='s'){if(S.steer!=null)tvx=cl((S.steer-c.x)*4,-7,7);else if(S.keys.l)tvx=-7;else if(S.keys.r)tvx=7;if(tvx)S.tipRun=false}
  else if(FRIEND){const g=S.gIn;if(g&&g.st)tvx=cl((g.sx-c.x)*4,-7,7);else if(g&&g.kx)tvx=g.kx*7}
  else{let th=null,bd=9;chasers(c).concat(S.me&&S.me.team!==c.team?[S.me]:[]).forEach(d=>{const ahead=dir*(d.y-c.y);if(ahead>-1&&!(d.stun>S.t)){const dd=dist(d,c);if(dd<bd){bd=dd;th=d}}});
   if(th)tvx=cl((c.x-th.x>=0?1:-1)*6*(1-bd/9)*1.8,-6.5,6.5);if(c.x<4)tvx=Math.max(tvx,3);if(c.x>FW-4)tvx=Math.min(tvx,-3)}
  const juke=c.fx&&c.fx.k==='juke'&&S.t-c.fx.t0<.28;if(juke)tvx=c.fx.side*11;
  c.vx+=(tvx-c.vx)*Math.min(1,dt*(juke?30:12));const sp=O==='s'?7.1:7.1,spinning=c.fx&&c.fx.k==='spin'&&S.t-c.fx.t0<.45;
  c.vy=dir*Math.max(4.2,Math.sqrt(Math.max(0,sp*sp-Math.min(c.vx*c.vx,sp*sp*.7))))*(spinning?.75:1);c.x=cl(c.x+c.vx*dt,.8,FW-.8);c.y+=c.vy*dt;
  if(c.fx&&S.t-c.fx.t0<.45){c.trail=c.trail||[];c.trail.push({x:c.x,y:c.y,t:S.t});c.trail=c.trail.filter(p=>S.t-p.t<.18)}else c.trail=[];
  if(dir*(c.y-(O==='s'?100:0))>=0){c.y=O==='s'?100.5:-.5;return endPlay('td',c.y)}
  for(const h of steered())if(h.team!==c.team&&dist(h,c)<1.25)return endPlay('tackle',c.y,whoOf(h));
  // In a friend game both runners are steered by a person, so both sides chase and break tackles alike.
  for(const d of chasers(c)){if(d.ps==null){d.ps=S.intRet?rnd(6.6,7.3):FRIEND?rnd(5.8,6.55):O==='s'?rnd(6,6.8):rnd(5.6,6.3);d.vx=0;d.vy=0}
   if(d.stun>S.t){const f=Math.pow(.05,dt);d.vx*=f;d.vy*=f;d.x+=d.vx*dt;d.y+=d.vy*dt;continue}
   const lead=cl(dist(d,c)/14,0,.8),slow=ct<.5?.5:1;steerTo(d,c.x+c.vx*lead,c.y+c.vy*lead,d.ps*slow,4.5,dt,1);
   if(dist(d,c)<.9){if(!d.tried&&!(c.fx&&S.t-c.fx.t0<.5)&&Math.random()<(FRIEND?.22:O==='s'?.28:.15)){breakTackle(c,d);continue}
    if(c.fx&&S.t-c.fx.t0<.5)continue;return endPlay('tackle',c.y)}}
 }
 S.floats.forEach(f=>f.t+=dt);S.floats=S.floats.filter(f=>f.t<1.2);
 camStep(dt)}
// The camera looks ahead of the offense, at the ball in the air, or at the runner. cam is in screen terms,
// so on the friend's turned-round field it is worked out the other way round.
function camStep(dt){const dir=dirOf(S.poss);let ty=S.los+9*dir;if(S.mode==='air'&&S.ball)ty=S.ball.y+5*dir;else if((S.mode==='run'||S.mode==='dead')&&S.car)ty=S.car.y+5*dir;
 if(FL)ty=100-ty;cam+=(ty-cam)*Math.min(1,dt*3.5);const half=H/2/sc;cam=cl(cam,-14+half,114-half)}

/* ---------- what happens, seen from this screen ---------- */
// Every banner, sound and floating word of a play comes through say(). In a friend game the host also sends
// each one to the friend's screen, which shows the same moment from the Beetles' side (show()).
const log=makeEventLog();
function say(e){if(FRIEND&&!GUEST)log.push(e,performance.now());show(e)}
function show(e){const mine=e.team===VIEW;
 if(e.k==='set')banner(mine?'Set…':'Get ready…',!mine&&S.tipDef?'Tap where your '+(VIEW==='s'?'gold sprout':'beetle')+' should run':null,0);
 else if(e.k==='hike'){banner('Hike!',null,500);sfx.hike()}
 else if(e.k==='kick'){sfx.kick();if(e.ok){if(mine)sfx.td();banner('It\'s good!',NAME[e.team]+' kick a '+e.d+'-yard field goal',1500)}else{sfx.bad();banner('No good!',NAME[e.team]+' miss from '+e.d+' yards',1500)}}
 else if(e.k==='punt'){sfx.kick();banner('Punt!',e.tb?'Touchback':NAME[other(e.team)]+' take over',1400)}
 else if(e.k==='kickoff'){$('card').classList.remove('on');sfx.kick();banner('Kickoff!',ballOf(e.team)+' at the 25',1300)}
 else if(e.k==='throw'){sfx.throw();if(mine)S.tipThrow=false}
 else if(e.k==='catch'){sfx.catch();const r=S.rcv[e.r];if(r)float(r.x,r.y+2,['Caught!','Wide open!','Golden catch!'][e.how],e.how===2?'#ffd84a':mine?RC[e.r]:'#c9c3ff')}
 else if(e.k==='int'){const c=S.car;if(mine){sfx.td();S.tipRun=true}else sfx.bad();if(c)float(c.x,c.y+2.5,'Interception!',mine?'#ffc93c':'#c9c3ff');
  banner(mine?'Picked off! Run it back!':'Picked off!',mine?'Drag to dodge the '+ONE[other(VIEW)]+'s':null,1000)}
 else if(e.k==='move'){const c=S.car;if(!c)return;if(e.spin){sfx.spin();part(c.x,c.y-.3,'leaf',12);part(c.x,c.y-.5,'dust',6);float(c.x,c.y+2.5,'Spin!','#ffc93c')}
  else{const side=c.fx?.side||1;sfx.juke();part(c.x-side*.8,c.y-.5,'dust',7);float(c.x,c.y+2.5,'Juke!','#7fe3ff')}}
 else if(e.k==='end')sayEnd(e)}
/* The end of a play in words: "You" is whoever this screen steers, and "Your ball" this screen's team. */
function sayEnd(e){const O=e.team,D=other(O),mine=O===VIEW,n=Math.abs(e.gain),you=e.who===(VIEW==='s'?1:2);let txt='Interception!',sub=null;
 sfx.whistle();const gainSub=NAME[O]+(e.gain>=0?' gain ':' lose ')+n;
 if(e.kind==='sack'){txt=you?'You got the sack!':'Sacked!';sub=you||!mine?NAME[O]+' lose '+n:'Loss of '+n}
 else if(e.kind==='tackle'){sfx.hit();if(you&&S.car)part(S.car.x,S.car.y,'dust',8);txt=you?'You made the tackle!':mine?(e.gain>=0?'Gain of '+n:'Loss of '+n):'Tackled!';sub=you||!mine?gainSub:null}
 else if(e.kind==='td'){txt=mine?'TOUCHDOWN!':NAME[O]+' score';sub=NAME[O]+' +7'}
 else if(e.kind==='inc'){txt='Incomplete';sub=e.why?'Overthrown':you?'You knocked it away!':'Knocked away';if(mine)sfx.bad()}
 else if(e.kind==='int'){if(mine)sfx.bad();else{sfx.td();confetti()}}
 if(e.res==='td'||e.res==='pick6'){if(mine){sfx.td();confetti()}else sfx.bad()}
 if(e.res==='pick6'){txt='Pick six!';sub=NAME[O]+' +7'}
 else if(e.res==='return'){txt=mine?'Great return!':NAME[O]+' return it';sub=(mine?'Your':NAME[O]+'\'')+' ball on '+spot(e.y,O)}
 else if(e.res==='safety'){txt='Safety!';sub=NAME[D]+' +2'}
 else if(e.res==='first')sub=(sub?sub+' · ':'')+'First down!';
 else if(e.res==='downs'){txt='Turnover on downs';sub=ballOf(D)}
 banner(txt,sub,1250)}
function fxStep(dt){S.parts.forEach(p=>{p.t+=dt;p.x+=p.vx*dt;p.y+=p.vy*dt;p.vx*=.92;p.vy*=.92;p.rot+=dt*8});S.parts=S.parts.filter(p=>p.t<p.life);
 S.conf.forEach(p=>{p.x+=p.vx*dt;p.y+=p.vy*dt;p.vy+=260*dt;p.r+=p.vr*dt});S.conf=S.conf.filter(p=>p.y<H+20)}
function confetti(){if(reduced)return;const cols=['#ffc93c','#ff9ad5','#8bd15a','#7fe3ff','#fff'];for(let i=0;i<90;i++)S.conf.push({x:rnd(0,W),y:rnd(-H*.3,0),vx:rnd(-60,60),vy:rnd(-40,120),r:rnd(0,6),vr:rnd(-8,8),c:cols[i%5],leaf:i%3===0})}

/* ---------- draw ---------- */
// X and Y turn a spot on the field into the screen. Yv is for the field's own markings, already in screen terms.
const X=x=>(FL?FW-x:x)*sc,Yv=v=>H/2-(v-cam)*sc,Y=y=>Yv(FL?100-y:y);
const rNum=i=>FL?3-i:i+1;
function draw(){ctx.clearRect(0,0,W,H);
 const y0=cam-H/2/sc-1,y1=cam+H/2/sc+1;
 ctx.fillStyle='#2a6b31';ctx.fillRect(0,0,W,H);
 for(let y=Math.floor(y0/5)*5;y<y1;y+=5){if(y<-10||y>=110)continue;ctx.fillStyle=(Math.floor(y/5)%2+2)%2?'#4aa350':'#55b25a';ctx.fillRect(0,Yv(y+5),W,5*sc+1)}
 // This screen's own end zone is at the bottom.
 const zones=[[-10,0,'#8a5a32','SPROUTS'],[100,110,'#6b5fc2','BEETLES']];if(FL){zones[0][2]='#6b5fc2';zones[0][3]='BEETLES';zones[1][2]='#8a5a32';zones[1][3]='SPROUTS'}
 zones.forEach(([a,b,c,t])=>{if(b<y0||a>y1)return;ctx.fillStyle=c;ctx.fillRect(0,Yv(b),W,10*sc);ctx.fillStyle='#ffffffcc';ctx.font='800 '+(5.2*sc)+'px '+FONT;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(t,W/2,Yv((a+b)/2));
  const fy=Yv(a>=100?b-1.6:a+1.6);for(let i=0;i<9;i++){const fx=X(3+i*6);ctx.fillStyle=t==='BEETLES'?'#ffc93c':'#ff9ad5';for(let k=0;k<5;k++){ctx.beginPath();ctx.arc(fx+Math.cos(k*1.26)*.55*sc,fy+Math.sin(k*1.26)*.55*sc,.42*sc,0,7);ctx.fill()}ctx.fillStyle='#e8503a';ctx.beginPath();ctx.arc(fx,fy,.35*sc,0,7);ctx.fill()}});
 ctx.fillStyle='#1f5426';if(y1>110)ctx.fillRect(0,0,W,Yv(110));if(y0<-10)ctx.fillRect(0,Yv(-10),W,H);
 ctx.strokeStyle='#ffffffb0';ctx.lineWidth=2;ctx.fillStyle='#ffffffd0';ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='700 '+(2.6*sc)+'px '+FONT;
 for(let y=0;y<=100;y+=5){if(y<y0||y>y1)continue;ctx.beginPath();ctx.moveTo(0,Yv(y));ctx.lineTo(W,Yv(y));ctx.lineWidth=y%50===0||y===0||y===100?3:1.5;ctx.stroke();
  if(y%10===0&&y>0&&y<100){const n=y>50?100-y:y;ctx.fillText(n,X(6),Yv(y));ctx.fillText(n,X(FW-6),Yv(y))}}
 ctx.lineWidth=1;for(let y=Math.ceil(Math.max(0,y0));y<Math.min(100,y1);y++){if(y%5===0)continue;[1,22.9,30.4,FW-1].forEach(x=>{ctx.beginPath();ctx.moveTo(X(x)-.5*sc,Yv(y));ctx.lineTo(X(x)+.5*sc,Yv(y));ctx.stroke()})}
 if(S.mode!=='start'&&S.mode!=='over'){ctx.lineWidth=3;ctx.strokeStyle='#3fa9ff';ctx.beginPath();ctx.moveTo(0,Y(S.los));ctx.lineTo(W,Y(S.los));ctx.stroke();if(S.fd>0&&S.fd<100){ctx.strokeStyle='#ffd23c';ctx.beginPath();ctx.moveTo(0,Y(S.fd));ctx.lineTo(W,Y(S.fd));ctx.stroke()}}
 // off: this screen's team has the ball. mine is the player this screen steers on defense, pal the friend's.
 const off=S.poss===VIEW,mine=VIEW==='s'?S.me:S.foe,pal=VIEW==='s'?S.foe:S.me;
 if(off&&(S.mode==='set'||(S.mode==='live'&&S.t-S.th<.8))){ctx.setLineDash([6,6]);ctx.lineWidth=3;S.rcv.forEach(r=>{ctx.strokeStyle=RC[r.i]+'cc';ctx.beginPath();r.rt.pts.forEach(([x,y],j)=>j?ctx.lineTo(X(x),Y(y)):ctx.moveTo(X(x),Y(y)));ctx.stroke()});ctx.setLineDash([])}
 if(off&&S.mode==='live'){S.rcv.forEach(r=>{const sep=Math.min(...defenders().filter(d=>!d.rush).map(d=>dist(d,r)));const c=sep>2.6?'#6dff7a':sep>1.6?'#ffe14a':'#ff5a4a';ctx.strokeStyle=c;ctx.lineWidth=3;ctx.beginPath();ctx.ellipse(X(r.x),Y(r.y)+.45*sc,1.5*sc,.75*sc,0,0,7);ctx.stroke()})}
 if(mine&&S.meT&&(S.mode==='live'||S.mode==='air'||S.mode==='run')){ctx.strokeStyle='#ffc93c';ctx.lineWidth=2;ctx.setLineDash([3,4]);ctx.beginPath();ctx.moveTo(X(mine.x),Y(mine.y));ctx.lineTo(X(S.meT.x),Y(S.meT.y));ctx.stroke();ctx.setLineDash([]);ctx.beginPath();ctx.arc(X(S.meT.x),Y(S.meT.y),.7*sc,0,7);ctx.stroke()}
 if(pal){const x=X(pal.x),y=Y(pal.y);ctx.strokeStyle='#c9c3ff';ctx.lineWidth=3;ctx.beginPath();ctx.ellipse(x,y+.45*sc,1.6*sc,.8*sc,0,0,7);ctx.stroke()}
 if(mine){const x=X(mine.x),y=Y(mine.y);ctx.fillStyle='#ffc93c55';ctx.strokeStyle='#ffc93c';ctx.lineWidth=3;ctx.beginPath();ctx.ellipse(x,y+.45*sc,1.6*sc,.8*sc,0,0,7);ctx.fill();ctx.stroke()}
 // dust under players
 S.parts.forEach(p=>{if(p.k!=='dust')return;const a=1-p.t/p.life;ctx.fillStyle='rgba(235,225,200,'+(a*.8)+')';ctx.beginPath();ctx.arc(X(p.x),Y(p.y),p.r*sc*(1+p.t/p.life*2.2),0,7);ctx.fill()});
 const all=[...S.ol,...S.dl,...S.def,...S.rcv];if(S.qb&&S.mode!=='start')all.push(S.qb);if(S.me)all.push(S.me);if(S.foe)all.push(S.foe);
 all.sort((a,b)=>b.y-a.y).forEach(p=>{if(p.y<y0-2||p.y>y1+2)return;player(p)});
 if(mine){const x=X(mine.x),y=Y(mine.y)-3.9*sc;ctx.fillStyle='#ffc93c';ctx.font='800 '+(1.5*sc)+'px '+FONT;ctx.strokeStyle='#0008';ctx.lineWidth=3;ctx.strokeText('YOU',x,y);ctx.fillText('YOU',x,y)}
 if(pal){const x=X(pal.x),y=Y(pal.y)-3.9*sc;ctx.fillStyle='#c9c3ff';ctx.font='800 '+(1.3*sc)+'px '+FONT;ctx.strokeStyle='#0008';ctx.lineWidth=3;ctx.strokeText('FRIEND',x,y);ctx.fillText('FRIEND',x,y)}
 if(off&&(S.mode==='live'||S.mode==='set'))S.rcv.forEach(r=>{const x=X(r.x),y=Y(r.y)-3.6*sc;ctx.fillStyle=RC[r.i];ctx.beginPath();ctx.arc(x,y,1*sc,0,7);ctx.fill();ctx.fillStyle='#2d2416';ctx.font='800 '+(1.4*sc)+'px '+FONT;ctx.fillText(rNum(r.i),x,y+.1*sc)});
 if(S.mode==='run'&&S.car&&off){ctx.strokeStyle='#fff';ctx.lineWidth=3;ctx.beginPath();ctx.ellipse(X(S.car.x),Y(S.car.y)+.45*sc,(1.4+Math.sin(S.t*10)*.12)*sc,.7*sc,0,0,7);ctx.stroke()}
 if(S.mode==='run'&&S.car&&!off){ctx.strokeStyle='#ff5a4a';ctx.lineWidth=3;ctx.beginPath();ctx.ellipse(X(S.car.x),Y(S.car.y)+.45*sc,(1.5+Math.sin(S.t*10)*.12)*sc,.75*sc,0,0,7);ctx.stroke()}
 // leaves and speed lines on top
 S.parts.forEach(p=>{if(p.k!=='leaf')return;const a=1-p.t/p.life;ctx.save();ctx.globalAlpha=a;ctx.translate(X(p.x),Y(p.y)-sc);ctx.rotate(p.rot);ctx.fillStyle='#7ad957';ctx.beginPath();ctx.ellipse(0,0,.5*sc,.22*sc,0,0,7);ctx.fill();ctx.restore()});
 const c=S.car;if(c&&c.fx&&c.fx.k==='juke'&&S.t-c.fx.t0<.4){const a=1-(S.t-c.fx.t0)/.4;ctx.strokeStyle='rgba(255,255,255,'+a+')';ctx.lineWidth=3;for(let i=-1;i<=1;i++){const sd=c.fx.side*(FL?-1:1),x=X(c.x)-sd*(1.4+Math.abs(i)*.3)*sc,y=Y(c.y)-.6*sc+i*.7*sc;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x-sd*2*sc,y);ctx.stroke()}}
 const b=S.ball;if(b){ctx.strokeStyle=off?RC[b.r.i]:'#ff5a4a';ctx.lineWidth=2.5;ctx.setLineDash([4,4]);ctx.beginPath();ctx.ellipse(X(b.x1),Y(b.y1),1.4*sc,.9*sc,0,0,7);ctx.stroke();ctx.setLineDash([]);ctx.fillStyle='#0004';ctx.beginPath();ctx.ellipse(X(b.x),Y(b.y),.5*sc,.3*sc,0,0,7);ctx.fill();football(X(b.x),Y(b.y)-b.h*sc,Math.atan2(Y(b.y1)-Y(b.y0),X(b.x1)-X(b.x0)),1,b.golden)}
 else if(S.mode==='run'&&S.car)football(X(S.car.x)+.75*sc,Y(S.car.y)+.15*sc,-1.2,1.3);
 else if(S.qb&&(S.mode==='live'||S.mode==='set'))football(X(S.qb.x)+.75*sc,Y(S.qb.y)+.15*sc,-1.2,1.3,S.golden&&off);
 ctx.textAlign='center';
 if(off&&S.mode==='live'&&S.tipThrow&&S.t-S.th>.7)pill('Tap the most open '+ONE[VIEW]+' to throw',H-28);
 else if(off&&S.mode==='live'&&S.golden&&S.t-S.th>.7)pill('Golden ball: this pass is a sure catch!',H-28);
 if(off&&S.mode==='run'&&S.tipRun)pill(S.intRet?'Run it back! Drag to dodge':'Drag left or right to dodge',H-28);
 if(!off&&!S.intRet&&S.tipDef&&(S.mode==='live'||S.mode==='air'||S.mode==='run'))pill(S.mode==='run'?'Catch the '+ONE[other(VIEW)]+' with the ball!':'Tap or drag to move YOU',H-28);
 S.floats.forEach(f=>{ctx.globalAlpha=Math.max(0,1-f.t/1.2);ctx.fillStyle=f.c;ctx.font='800 '+(2.4*sc)+'px '+FONT;ctx.strokeStyle='#0008';ctx.lineWidth=4;const y=Y(f.y)-f.t*30;ctx.strokeText(f.txt,X(f.x),y);ctx.fillText(f.txt,X(f.x),y);ctx.globalAlpha=1});
 S.conf.forEach(p=>{ctx.save();ctx.translate(p.x,p.y);ctx.rotate(p.r);ctx.fillStyle=p.c;if(p.leaf){ctx.beginPath();ctx.ellipse(0,0,7,3.5,0,0,7);ctx.fill()}else ctx.fillRect(-4,-3,8,6);ctx.restore()})}
function player(p){const x=X(p.x),y=Y(p.y);let rot=0,sx=1;
 if(p.fx&&p.fx.k==='spin'){const k=(S.t-p.fx.t0)/.45;if(k<1)rot=(1-Math.pow(1-k,2))*6.283}
 if(p.whiff&&p.stun>S.t){const k=Math.min(1,(S.t-p.whiff.t0)/.2);rot=p.whiff.side*1.35*k;sx=1+.25*k}
 if(p.trail&&p.trail.length)p.trail.forEach((q,i)=>{ctx.save();ctx.globalAlpha=.18+i*.05;ctx.translate(X(q.x)-x,Y(q.y)-y);p.team==='s'?sprout(p):beetle(p);ctx.restore()});
 if(rot||sx!==1){ctx.save();ctx.translate(x,y-.6*sc);ctx.rotate(rot);ctx.scale(sx,1);ctx.translate(-x,-(y-.6*sc));p.team==='s'?sprout(p):beetle(p);ctx.restore()}else p.team==='s'?sprout(p):beetle(p)}
function pill(t,y){ctx.font='800 17px '+FONT;const w=ctx.measureText(t).width+28;ctx.fillStyle='#000a';ctx.beginPath();ctx.roundRect(W/2-w/2,y-16,w,32,16);ctx.fill();ctx.fillStyle='#fff';ctx.textBaseline='middle';ctx.fillText(t,W/2,y+1)}
function football(x,y,a,k=1,gold=false){const r=.55*sc*k;ctx.save();ctx.translate(x,y);ctx.rotate(a);if(gold){ctx.fillStyle='#ffd84a88';ctx.beginPath();ctx.arc(0,0,r*1.7,0,7);ctx.fill()}ctx.fillStyle=gold?'#f2b705':'#8a4b22';ctx.beginPath();ctx.ellipse(0,0,r,r*.62,0,0,7);ctx.fill();ctx.strokeStyle='#fff';ctx.lineWidth=1.3;ctx.beginPath();ctx.moveTo(-r*.4,0);ctx.lineTo(r*.4,0);for(let i=-1;i<=1;i++){ctx.moveTo(i*r*.2,-r*.2);ctx.lineTo(i*r*.2,r*.2)}ctx.stroke();ctx.restore()}
function legs(x,y,r,col,moving){const k=moving?Math.sin(S.t*16)*.18*r:0;ctx.fillStyle='#0003';ctx.beginPath();ctx.ellipse(x,y+.5*r,r*.95,r*.32,0,0,7);ctx.fill();
 ctx.fillStyle=col;ctx.beginPath();ctx.ellipse(x-.32*r,y+.42*r+k,.22*r,.13*r,0,0,7);ctx.ellipse(x+.32*r,y+.42*r-k,.22*r,.13*r,0,0,7);ctx.fill()}
const moving=p=>(S.mode==='live'||S.mode==='air'||S.mode==='run')&&Math.hypot(p.vx||0,p.vy||0)>.5||(p===S.car&&S.mode==='run');
function sprout(p){const x=X(p.x),y=Y(p.y),r=sc;const bob=moving(p)?Math.sin(S.t*16)*.06*r:0;
 legs(x,y,r,'#5a3a22',moving(p));
 ctx.fillStyle=p.qb?'#ff8a3d':'#ffc93c';ctx.strokeStyle='#a06b12';ctx.lineWidth=1.2;ctx.beginPath();ctx.ellipse(x,y+.12*r+bob,.42*r,.32*r,0,0,7);ctx.fill();ctx.stroke();
 const hy=y-.75*r+bob,hr=1.12*r;
 ctx.strokeStyle='#3b8f2c';ctx.lineWidth=Math.max(2,.12*r);ctx.beginPath();ctx.moveTo(x,hy-hr*.92);ctx.quadraticCurveTo(x+hr*.12,hy-hr*1.15,x,hy-hr*1.32);ctx.stroke();
 ctx.fillStyle='#7ad957';ctx.strokeStyle='#2f7a26';ctx.lineWidth=1;[-1,1].forEach(s=>{ctx.beginPath();ctx.ellipse(x+s*hr*.36,hy-hr*1.34,hr*.38,hr*.16,s*-.45,0,7);ctx.fill();ctx.stroke()});
 ctx.fillStyle='#3e9b3a';ctx.strokeStyle='#1f5a1c';ctx.lineWidth=1.6;ctx.beginPath();ctx.arc(x,hy,hr,0,7);ctx.fill();ctx.stroke();
 ctx.fillStyle='#2f8a2e';[-1,1].forEach(s=>{ctx.beginPath();ctx.ellipse(x+s*hr*.55,hy-hr*.35,hr*.26,hr*.12,s*.9,0,7);ctx.fill()});
 ctx.fillStyle='#ffffff45';ctx.beginPath();ctx.ellipse(x-hr*.4,hy-hr*.5,hr*.28,hr*.15,-.6,0,7);ctx.fill();
 ctx.strokeStyle=p.qb?'#ff8a3d':'#ffc93c';ctx.lineWidth=hr*.2;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(x,hy-hr*.9);ctx.lineTo(x,hy-hr*.3);ctx.stroke();ctx.lineCap='butt';
 ctx.fillStyle='#fde9c7';ctx.beginPath();ctx.ellipse(x,hy+hr*.3,hr*.58,hr*.44,0,0,7);ctx.fill();
 ctx.fillStyle='#2d2416';ctx.beginPath();ctx.arc(x-hr*.22,hy+hr*.2,hr*.1,0,7);ctx.arc(x+hr*.22,hy+hr*.2,hr*.1,0,7);ctx.fill();
 ctx.fillStyle='#fff';ctx.beginPath();ctx.arc(x-hr*.19,hy+hr*.17,hr*.035,0,7);ctx.arc(x+hr*.25,hy+hr*.17,hr*.035,0,7);ctx.fill();
 ctx.strokeStyle='#eeeeee';ctx.lineWidth=Math.max(1.6,.1*r);ctx.beginPath();ctx.moveTo(x-hr*.72,hy+hr*.42);ctx.lineTo(x+hr*.72,hy+hr*.42);ctx.moveTo(x-hr*.52,hy+hr*.66);ctx.lineTo(x+hr*.52,hy+hr*.66);ctx.moveTo(x,hy+hr*.32);ctx.lineTo(x,hy+hr*.76);ctx.stroke();
 ctx.fillStyle='#1f5a1c';ctx.beginPath();ctx.arc(x-hr*.84,hy+hr*.05,hr*.11,0,7);ctx.arc(x+hr*.84,hy+hr*.05,hr*.11,0,7);ctx.fill()}
function beetle(p){const x=X(p.x),y=Y(p.y),r=sc;const bob=moving(p)?Math.sin(S.t*16)*.06*r:0;
 legs(x,y,r,'#1c165a',moving(p));
 ctx.fillStyle='#4b3fa6';ctx.strokeStyle='#241d63';ctx.lineWidth=1.2;ctx.beginPath();ctx.ellipse(x,y+.12*r+bob,.42*r,.32*r,0,0,7);ctx.fill();ctx.stroke();
 const hy=y-.75*r+bob,hr=1.12*r;
 ctx.strokeStyle='#2b2470';ctx.lineWidth=Math.max(2,.11*r);[-1,1].forEach(s=>{ctx.beginPath();ctx.moveTo(x+s*hr*.3,hy-hr*.85);ctx.quadraticCurveTo(x+s*hr*.45,hy-hr*1.5,x+s*hr*.95,hy-hr*1.42);ctx.stroke();ctx.fillStyle='#ffc93c';ctx.beginPath();ctx.arc(x+s*hr*.95,hy-hr*1.42,hr*.14,0,7);ctx.fill()});
 ctx.fillStyle='#4b3fa6';ctx.strokeStyle='#1c165a';ctx.lineWidth=1.6;ctx.beginPath();ctx.arc(x,hy,hr,0,7);ctx.fill();ctx.stroke();
 ctx.strokeStyle='#2b2470';ctx.lineWidth=1.5;ctx.beginPath();ctx.arc(x,hy,hr*.78,3.6,5.82);ctx.stroke();
 ctx.fillStyle='#ffffff40';ctx.beginPath();ctx.ellipse(x-hr*.4,hy-hr*.5,hr*.28,hr*.15,-.6,0,7);ctx.fill();
 ctx.strokeStyle='#e8503a';ctx.lineWidth=hr*.2;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(x,hy-hr*.9);ctx.lineTo(x,hy-hr*.3);ctx.stroke();ctx.lineCap='butt';
 ctx.fillStyle='#17124a';ctx.beginPath();ctx.ellipse(x,hy+hr*.3,hr*.58,hr*.44,0,0,7);ctx.fill();
 ctx.fillStyle='#fff';ctx.beginPath();ctx.arc(x-hr*.22,hy+hr*.2,hr*.12,0,7);ctx.arc(x+hr*.22,hy+hr*.2,hr*.12,0,7);ctx.fill();
 ctx.fillStyle='#17124a';ctx.beginPath();ctx.arc(x-hr*.2,hy+hr*.22,hr*.05,0,7);ctx.arc(x+hr*.24,hy+hr*.22,hr*.05,0,7);ctx.fill();
 ctx.strokeStyle='#ffc93c';ctx.lineWidth=Math.max(1.6,.1*r);ctx.beginPath();ctx.moveTo(x-hr*.72,hy+hr*.42);ctx.lineTo(x+hr*.72,hy+hr*.42);ctx.moveTo(x-hr*.52,hy+hr*.66);ctx.lineTo(x+hr*.52,hy+hr*.66);ctx.moveTo(x,hy+hr*.32);ctx.lineTo(x,hy+hr*.76);ctx.stroke();
 if(p.stun>S.t){ctx.fillStyle='#ffc93c';ctx.font='800 '+(1.2*sc)+'px '+FONT;[0,2.1,4.2].forEach(a=>ctx.fillText('★',x+Math.cos(S.t*7+a)*hr*.9,hy-hr*1.1+Math.sin(S.t*7+a)*hr*.25))}}
/* ---------- loop ---------- */
// The flow's waits (a banner, then the next play) run on game time, so a pause holds them too.
const timers=[];
function later(fn,ms){timers.push({at:S.wall+(ms||0)/1000,fn,game:S.game})}
function runTimers(){for(let i=0;i<timers.length;){const t=timers[i];if(t.at<=S.wall){timers.splice(i,1);if(t.game===S.game)t.fn()}else i++}}
const IDLE=new Set(['start','over','pick','quiz']);
function loop(ts){const dt=Math.min(.05,(ts-last)/1000||0);last=ts;
 // The friend's screen runs nothing itself: it eases its players toward the host's last snapshot.
 if(GUEST){if(!S.paused){S.t+=dt;guestStep(dt);if(!IDLE.has(S.mode))camStep(dt);fxStep(dt)}guestSend()}
 else if(!S.paused){S.wall+=dt;runTimers();if(!IDLE.has(S.mode))update(dt);else S.t+=dt;fxStep(dt)}
 if(FRIEND&&!GUEST)hostSend();
 syncPause();draw();requestAnimationFrame(loop)}

/* ---------- pause ---------- */
// Pause works whenever the field is in play (not on a card, the play picker, or a question).
const canPause=()=>!S.paused&&!IDLE.has(S.mode)&&!$('card').classList.contains('on')&&!quiz.busy;
function resetInputs(){S.keys={};S.steer=null;S.drag=null;S.mDown=false}
// In a friend game the host pauses and resumes both screens; the friend's screen asks it to (fromRoom: the host said so).
function pause(fromRoom=false){if(!fromRoom&&!canPause())return;
 if(FRIEND&&!fromRoom){if(GUEST){friend.send('pause-request');return}friend.send('pause')}
 if(S.paused)return;S.paused=true;resetInputs();$('quit').hidden=!FRIEND;$('paused').classList.add('on');setTimeout(()=>$('resume').focus({preventScroll:true}),30)}
function resume(fromRoom=false){if(!S.paused)return;
 if(FRIEND&&!fromRoom){if(GUEST){friend.send('resume-request');return}friend.send('resume')}
 S.paused=false;resetInputs();$('paused').classList.remove('on');cv.focus({preventScroll:true})}
// The pause button shows only while the field is in play.
function syncPause(){const hide=IDLE.has(S.mode)||S.paused;if($('pause').hidden!==hide)$('pause').hidden=hide}
$('pause').onclick=()=>pause();
$('resume').onclick=()=>resume();
addEventListener('blur',resetInputs);
document.addEventListener('visibilitychange',()=>{resetInputs();if(document.hidden)pause()});

/* ---------- input ---------- */
function world(e){const b=cv.getBoundingClientRect();const px=(e.clientX-b.left),py=(e.clientY-b.top),x=px/sc,y=cam+(H/2-py)/sc;return FL?{x:FW-x,y:100-y}:{x,y}}
// The player this screen steers on defense: the gold sprout, or the beetle on the friend's screen.
const myDef=()=>GUEST?S.foe:S.me;
const meLive=()=>myDef()&&(S.mode==='live'||S.mode==='air'||S.mode==='run'||S.mode==='set');
const throwAs=r=>GUEST?guestThrow(r):throwTo(r);
cv.addEventListener('pointerdown',e=>{if(S.paused)return;const w=world(e);
 if(meLive()){S.meT={x:cl(w.x,.8,FW-.8),y:w.y};S.tipDef=false;S.mDown=true;cv.setPointerCapture?.(e.pointerId);return}
 if(S.poss!==VIEW)return;
 if(S.mode==='live'){let best=null,bd=9;S.rcv.forEach(r=>{const d=Math.hypot(r.x-w.x,r.y-w.y);if(d<bd){bd=d;best=r}});if(best)throwAs(best)}
 else if(S.mode==='run'&&S.car){S.drag={wx:w.x,cx:S.car.x};S.steer=S.car.x;cv.setPointerCapture?.(e.pointerId)}});
cv.addEventListener('pointermove',e=>{if(S.paused)return;if(meLive()&&S.mDown){const w=world(e);S.meT={x:cl(w.x,.8,FW-.8),y:w.y}}else if(S.mode==='run'&&S.drag)S.steer=cl(S.drag.cx+(world(e).x-S.drag.wx)*1.5,1,FW-1)});
['pointerup','pointercancel'].forEach(n=>cv.addEventListener(n,()=>{S.steer=null;S.drag=null;S.mDown=false}));
// The receiver with the most room, for Space, Enter, and the controller's A.
function mostOpen(){let best=null,room=-1;for(const r of S.rcv){const sep=Math.min(...defenders().filter(d=>!d.rush).map(d=>dist(d,r)));if(sep>room){room=sep;best=r}}return best}
const KM={ArrowLeft:'l',a:'l',ArrowRight:'r',d:'r',ArrowUp:'u',w:'u',ArrowDown:'d',s:'d'};
addEventListener('keydown',e=>{
 if(e.key==='Escape'||e.key==='p'||e.key==='P'){if(S.paused){resume();e.preventDefault()}else if(canPause()){pause();e.preventDefault()}return}
 if(S.paused||quiz.busy)return;
 const k=KM[e.key];if(k&&!IDLE.has(S.mode)){S.keys[k]=1;if(myDef())S.tipDef=false;e.preventDefault()}
 if(S.poss!==VIEW||S.mode!=='live')return;
 // 1, 2 and 3 are the receivers' numbers as this screen shows them, left to right.
 if('123'.includes(e.key)&&e.key.length===1){const r=S.rcv[FL?3-e.key:e.key-1];if(r)throwAs(r)}
 // Space and Enter press a focused button as usual; on the field they throw to the most open receiver.
 else if((e.key===' '||e.key==='Enter')&&!e.target?.closest?.('button')){e.preventDefault();const r=mostOpen();if(r)throwAs(r)}});
addEventListener('keyup',e=>{const k=KM[e.key];if(k)S.keys[k]=0});

/* ---------- play with a friend ---------- */
// Each player on their own device, through a room online or on the same Wi-Fi. The host plays the Sprouts
// and its device runs every play; the friend plays the Beetles: it picks their plays and defenses, throws,
// steers their runner, and steers a beetle on defense. Friend games are Arcade: no questions or stars.
let room={},snapAt=-Infinity,inAt=-Infinity;
// The friend's screen: the last event it showed, the pick number it is on, shown and answered, and its throws.
let gLast=0,gPick=-1,gShown=-1,gPicked=-1,gPickMsg=null,gPickAt=0,gTh=0,gR=0;
const invitedRoom=roomCode(new URLSearchParams(location.search).get('room'));
function setView(){VIEW=GUEST?'b':'s';FL=GUEST;$('hud').classList.toggle('flip',GUEST);hud()}
function clearField(){setup(PLAYS[0],DEFS[0]);S.rcv=[];S.def=[];S.me=null;S.foe=null}
/* Host: the game to the friend's screen, at most every 60 ms (the room drops faster ones), with recent events. */
function hostSend(){const now=performance.now();if(now-snapAt<60)return;snapAt=now;const {events,first}=log.take(now);
 friend.send('snap',packBowlSnapshot(S,{play:S.play?PLAYS.indexOf(S.play):-1,pick:S.pk,picked:!!S.gpk,events,first}))}
/* Host: the friend's controls, for this play only. A new throw count is a throw. */
function hostInput(data){const g=readBowlInput(data);if(!g)return;const threw=g.th!==S.gTh;S.gTh=g.th;if(g.n!==S.pk)return;S.gIn=g;
 if(threw&&S.poss==='b'&&S.mode==='live'&&S.rcv[g.r])throwTo(S.rcv[g.r])}
/* Friend's screen: its controls every 50 ms while a play is on. Keys are turned to the host's field. */
function guestSend(){if(!['set','live','air','run'].includes(S.mode)||S.paused)return;const now=performance.now();if(now-inAt<50)return;inAt=now;
 const f=FL?-1:1,kx=((S.keys.r?1:0)-(S.keys.l?1:0))*f,ky=((S.keys.u?1:0)-(S.keys.d?1:0))*f;
 if((kx||ky)&&S.foe)S.meT=null;if(S.mode==='run'&&S.poss===VIEW&&(kx||S.steer!=null))S.tipRun=false;
 friend.send('input',packBowlInput({n:gPick,aim:S.foe?S.meT:null,kx,ky,steer:S.poss===VIEW?S.steer:null,th:gTh,r:gR}))}
function guestThrow(r){if(S.mode!=='live')return;gTh=(gTh+1)%256;gR=r.i;S.tipThrow=false;inAt=-Infinity}
/* Friend's screen: a snapshot from the host. Players ease toward it; a new play puts them in place. */
function place(o,row,snap){o.tx=row.x;o.ty=row.y;if(snap||o.x==null||Math.hypot(o.x-row.x,o.y-row.y)>6){o.x=row.x;o.y=row.y}
 o.vx=row.moving?1:0;o.vy=0;
 if(row.stun&&!o.wasStun)o.whiff={t0:S.t,side:row.lean};o.wasStun=row.stun;o.stun=row.stun?S.t+.3:0;
 if(row.spin&&!o.wasSpin)o.fx={k:'spin',t0:S.t};o.wasSpin=row.spin;
 if(row.juke&&!o.wasJuke)o.fx={k:'juke',t0:S.t,side:row.juke};o.wasJuke=!!row.juke;return o}
function useSnap(data){if(S.mode==='over')return;const s=readBowlSnapshot(data);if(!s||s.mode==='over')return;
 const fresh=s.pick!==gPick;gPick=s.pick;if(fresh){S.meT=null;S.steer=null;S.drag=null;S.mDown=false}
 Object.assign(S,{mode:s.mode,sp:s.sp,be:s.be,half:s.half,clock:s.clock,poss:s.poss,down:s.down,los:s.los,fd:s.fd,intRet:s.intRet,th:S.t-s.lt});
 const O=S.poss,D=other(O),put=(old,row,team,extra)=>row?place(old&&old.team===team?old:{team,...extra},row,fresh):null,list=(old,rows,team)=>rows.map((row,i)=>put(old[i],row,team));
 S.qb=put(S.qb,s.qb,O,{qb:1});S.rcv=list(S.rcv,s.rcv,O);S.rcv.forEach((r,i)=>{r.i=i});S.def=list(S.def,s.def,D);S.ol=list(S.ol,s.ol,O);S.dl=list(S.dl,s.dl,D);
 S.me=put(S.me,s.me,'s',{me:1});S.foe=put(S.foe,s.foe,'b',{me:1});
 if(s.play>=0&&S.rcv.length===3&&(fresh||S.mode==='set'||!S.rcv[0].rt)){const p=PLAYS[s.play],dir=dirOf(O);S.play=p;S.rcv.forEach((r,i)=>{r.rt=route(RX[i],S.los-.6*dir,p.r[i],dir)})}
 const g=s.car&&{rcv:S.rcv,def:S.def,ol:S.ol,dl:S.dl,qb:[S.qb],me:[S.me],foe:[S.foe]}[s.car.group];S.car=g?g[s.car.i]||null:null;
 const b=s.ball;if(b){const o=S.ball||{x:b.x,y:b.y};S.ball=Object.assign(o,{tx:b.x,ty:b.y,h:b.h,x1:b.x1,y1:b.y1,x0:S.qb?S.qb.x:b.x,y0:S.qb?S.qb.y:b.y,r:S.rcv[b.r]||{i:b.r},golden:b.golden})}else S.ball=null;
 if(s.paused&&!S.paused)pause(true);else if(!s.paused&&S.paused)resume(true);
 hud();
 // This screen's pick: the cards once per pick, and the pick again if the host has not got it yet.
 if(S.mode==='pick'&&!s.picked){if(gPicked!==s.pick&&gShown!==s.pick){gShown=s.pick;guestPick(s.pick)}
  else if(gPicked===s.pick&&gPickMsg&&performance.now()-gPickAt>800){gPickAt=performance.now();friend.send('pick',gPickMsg)}}
 else if(S.mode!=='pick')clearPick();
 const news=freshEvents(s,gLast);gLast=news.last;for(const e of news.events)guestEvent(e)}
function guestStep(dt){const k=Math.min(1,dt*18);for(const p of everyone())if(p.tx!=null){p.x+=(p.tx-p.x)*k;p.y+=(p.ty-p.y)*k}
 const b=S.ball;if(b&&b.tx!=null){b.x+=(b.tx-b.x)*k;b.y+=(b.ty-b.y)*k}
 const c=S.car;if(c&&S.mode==='run'&&c.fx&&S.t-c.fx.t0<.45){c.trail=c.trail||[];c.trail.push({x:c.x,y:c.y,t:S.t});c.trail=c.trail.filter(q=>S.t-q.t<.18)}else if(c)c.trail=[];
 S.floats.forEach(f=>f.t+=dt);S.floats=S.floats.filter(f=>f.t<1.2)}
/* Friend's screen: the Beetles' choices. A play (or, on 4th down, a kick or a punt) when they have the ball, else a defense. */
function guestPick(n){const c=$('cards');c.innerHTML='';
 const send=(kind,i=0)=>{if(gPicked===n)return;gPicked=n;gPickMsg=packBowlPick(n,kind,i);gPickAt=performance.now();friend.send('pick',gPickMsg);
  $('pickT').textContent='Waiting for your friend…';c.querySelectorAll('button').forEach(b=>{b.disabled=true})};
 if(S.poss==='b'){$('pickT').textContent='Pick a play';
  [...PLAYS.keys()].sort(()=>Math.random()-.5).slice(0,3).forEach(i=>addCard(c,PLAYS[i].n,null,()=>send('play',i),null,m=>mini(m,PLAYS[i],true)));
  const k=fourth('b');if(k&&k.fg)addCard(c,'Kick a field goal · '+k.d+' yards · '+Math.round(k.pr*100)+'%',null,()=>send('kick'),'fg');
  else if(k)addCard(c,'Punt it away',null,()=>send('punt'),'fg')}
 else{$('pickT').textContent='Pick your defense';DEFS.forEach((d,i)=>addCard(c,d.n,d.db,()=>send('defense',i)))}
 $('pick').classList.add('on');setTimeout(()=>c.querySelector('button')?.focus({preventScroll:true}),50)}
function guestEvent(e){if(e.k==='kickoff')$('card').classList.remove('on');if(e.k==='half')card('Halftime','Sprouts '+S.sp+', Beetles '+S.be+'. Your Beetles get the ball to start the second half. Your friend starts it.','OK',()=>{});else show(e)}
function guestOver(o){ST=o.stats;S.sp=o.score[0];S.be=o.score[1];S.paused=false;$('paused').classList.remove('on');clearPick();over()}
/* The room panel. */
function paintRoom(){const players=room.players||[],host=!!room.host,active=!!room.active,code=room.code||'',ready=players.length===2;
 $('friend-status').textContent=room.status||(!active?'Start a room, or type a room code to join.':!room.connected?'Connecting to the room…':!ready?'Waiting for your friend…':
  host?'Your friend is here! You play the Sprouts. Kick off when you are ready.':'Connected! You play the Beetles. Waiting for your friend to kick off.');
 $('friend-roster').textContent=room.connected?players.map(p=>p.id===room.id?'You':'Friend').join(' · '):'';
 for(const id of ['friend-host','friend-wifi-host','friend-wifi-join'])$(id).hidden=active;
 $('friend-code-row').hidden=active;
 $('friend-start').hidden=!host||!room.connected;$('friend-start').disabled=!ready;
 $('friend-wifi-add').hidden=!host||room.mode!=='wifi-host'||ready;$('friend-wifi-add').disabled=!!room.pairing;
 const invite=new URL('index.html',location.href);invite.searchParams.delete('debug');invite.searchParams.set('room',code);
 $('friend-invite-row').hidden=!code||!host||ready;$('friend-invite').href=invite.href;$('friend-invite').textContent=invite.href;
 $('friend-code-show').hidden=!code||!host||ready;$('friend-code-show').textContent=code?'Room code: '+code.toUpperCase():''}
// Leaves a friend game on this screen (not the room) and clears the field.
function leaveGame(){FRIEND=false;GUEST=false;S.game++;timers.length=0;S.paused=false;$('paused').classList.remove('on');clearPick();resetInputs();
 Object.assign(S,{mode:'start',ball:null,car:null,intRet:false,golden:false});setView();clearField()}
function friendPanel(){leaveGame();$('card').classList.remove('on');$('friend-room').classList.add('on');paintRoom();
 setTimeout(()=>[...$('friend-room').querySelectorAll('button')].find(b=>b.offsetParent)?.focus({preventScroll:true}),50)}
function startFriendGame(host){$('friend-room').classList.remove('on');$('card').classList.remove('on');leaveGame();FRIEND=true;GUEST=!host;setView();
 log.reset();gLast=0;gPick=gShown=gPicked=-1;gPickMsg=null;gTh=gR=0;Object.assign(S,{gTh:0,gIn:null,pk:0});snapAt=inAt=-Infinity;
 if(host)reset();
 else{ST=makeStats();Object.assign(S,{sp:0,be:0,half:1,clock:HALF,newDrive:false,catchY:null,floats:[],conf:[],parts:[],mode:'dead',qb:null,ol:[],dl:[],rcv:[],def:[],me:null,foe:null});hud();banner('Get ready!','Your friend kicks off',0)}}
const friend=makeBowlFriends({
 update(next){room=next;if($('friend-room').classList.contains('on'))paintRoom()},
 roster(players){if(FRIEND&&players.length<2){friendPanel();$('friend-status').textContent='Your friend left. Invite them back to play again.'}},
 event(data){if(!data)return;const hosting=FRIEND&&!GUEST&&room.host;
  if(data.t==='start'&&!room.host){const st=readBowlStart(data);if(!st)return;
   if(st.v!==FRIEND_VERSION){friendPanel();friend.leave('Your friend has a different Sprout Bowl. Close Little Sprouts on both devices, open it again, then start a new room.')}
   else if(room.players?.length===2)startFriendGame(false)}
  else if(data.t==='snap'&&GUEST)useSnap(data);
  else if(data.t==='input'&&hosting)hostInput(data);
  else if(data.t==='pick'&&hosting){const g=readBowlPick(data);if(g)guestPicked(g)}
  else if(data.t==='over'&&GUEST&&S.mode!=='over'){const o=readBowlOver(data);if(o)guestOver(o)}
  else if(data.t==='pause-request'&&hosting)pause();
  else if(data.t==='pause'&&GUEST)pause(true);
  else if(data.t==='resume-request'&&hosting)resume();
  else if(data.t==='resume'&&GUEST)resume(true)},
 lost(){if(FRIEND||$('friend-room').classList.contains('on'))friendPanel()},
});
$('friend-host').onclick=()=>friend.host();
$('friend-wifi-host').onclick=()=>friend.hostWifi();
$('friend-wifi-join').onclick=()=>friend.guestWifi();
$('friend-wifi-add').onclick=()=>friend.add();
$('friend-join').onclick=()=>{const code=roomCode($('friend-code').value.trim().toLowerCase());if(code)friend.join(code);else $('friend-status').textContent='Type the four-letter room code from your friend.'};
$('friend-start').onclick=()=>{if(!room.host||room.players?.length!==2)return;friend.send('start',{v:FRIEND_VERSION});startFriendGame(true)};
$('friend-back').onclick=()=>{friend.leave();$('friend-room').classList.remove('on');startCard()};
$('friend-copy').onclick=async()=>{try{await navigator.clipboard.writeText($('friend-invite').href);$('friend-status').textContent='Invite link copied!'}catch{$('friend-status').textContent='Copy the invite address shown above.'}};
$('quit').onclick=()=>{friend.leave();leaveGame();startCard()};

/* ---------- start ---------- */
resize();hud();setup(PLAYS[0],DEFS[0]);S.rcv=[];S.def=[];S.me=null;
if(!quiz.live){
 // On its own page, Little Sprouts' controller layer runs here too (the map is in lib/sidecar.js).
 document.documentElement.setAttribute('data-pad-standalone','');
 void import('../../lib/pad.js?v=offline5');
}
if(new URLSearchParams(location.search).has('debug'))globalThis.__bowl={S,stats:()=>ST,quiz,room:()=>room};
card('Sprout Bowl','Loading…','Kick off',()=>kickoff('s'));$('box').querySelector('button').disabled=true;
// The first card. Play with a friend is Arcade only, so it is not offered in learning play.
function startCard(){card('Sprout Bowl','A full game against the Beetles: two halves, two minutes each. You play offense and defense.','Kick off',reset,['Before each Sprouts drive, answer a question. A right answer gives you the golden ball: your next pass is a sure catch.','On offense, pick a play and tap the sprout with the green ring to throw (or press 1, 2, 3).','After the catch, drag left or right to dodge. Spin and juke moves happen when you break a tackle.','On defense, pick a defense, then tap or drag to move your gold sprout and tackle the beetle with the ball.']);
 if(!learning){const a=el('div','actions'),B=button('🤝 Play with a friend',friendPanel,'btn soft');B.id='friend';a.append(B);$('box').append(a)}}
quiz.ready().then(ready=>{learning=ready;startCard();
 if(invitedRoom&&!learning){friendPanel();friend.join(invitedRoom)}});
requestAnimationFrame(loop);
