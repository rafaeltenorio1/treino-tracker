/* Desenhos dos exercícios.
 *
 * Um boneco articulado em SVG: cada exercício de FIG é um par de poses (a = início, b = fim),
 * o músculo em destaque (m) e o aparelho (e, f, g: atrás, no meio e na frente do corpo).
 * A chave é o slug do catálogo. v: 'l' = de lado, 'f' = de frente. k: instante da imagem parada.
 * desenho(slug) devolve a imagem parada; desenho(slug, t), com t de 0 a 1, um ponto do movimento.
 * arc: a mão (m) ou o pé (p) gira pela articulação, para o braço esticado continuar esticado.
 * giro: pedalada, com t de 0 a 1 = uma volta. De lado, a pessoa olha sempre para a direita,
 * então cotovelo e joelho só dobram para o lado certo; de frente, c diz o lado do cotovelo.
 * As cores vêm das variáveis de css/figuras.css. O SVG é montado só com dados deste arquivo,
 * nunca com texto vindo da API.
 */
const n1=v=>Math.round(v*10)/10,mix=(a,b,t)=>a==null?b:b==null?a:Array.isArray(a)?a.map((v,i)=>v+(b[i]-v)*t):typeof a==='number'?a+(b-a)*t:a;
const ln=(p,c,w)=>`<polyline class="${c}" points="${p.map(q=>q.map(n1).join(',')).join(' ')}" stroke-width="${w}"/>`;
const ci=(p,r,c)=>`<circle class="${c}" cx="${n1(p[0])}" cy="${n1(p[1])}" r="${r}"/>`;
/* articulação do meio (cotovelo, joelho) a partir das pontas */
const junta=(a,b,l1,l2,s)=>{let dx=b[0]-a[0],dy=b[1]-a[1],d=Math.hypot(dx,dy)||.01;const m=l1+l2-.05;if(d>m){b=[a[0]+dx/d*m,a[1]+dy/d*m];dx=b[0]-a[0];dy=b[1]-a[1];d=m}const k=(l1*l1-l2*l2+d*d)/(2*d),h=Math.sqrt(Math.max(0,l1*l1-k*k));return[[a[0]+dx/d*k-s*dy/d*h,a[1]+dy/d*k+s*dx/d*h],b]};
/* movimento que gira pelas articulações (arc): interpola os ângulos, não a posição da mão ou do pé */
const menorAng=x=>Math.atan2(Math.sin(x),Math.cos(x)),ang=(a,b)=>Math.atan2(b[1]-a[1],b[0]-a[0]);
const arco=(oa,ma,ob,mb,o,t,l,s)=>{const[ca,m1]=junta(oa,ma,l,l,s),[cb,m2]=junta(ob,mb,l,l,s),a=ang(oa,ca),b=ang(ob,cb),fa=menorAng(ang(ca,m1)-a),fb=menorAng(ang(cb,m2)-b),u=a+menorAng(b-a)*t,f=u+fa+(fb-fa)*t,c=[o[0]+l*Math.cos(u),o[1]+l*Math.sin(u)];return[c,[c[0]+l*Math.cos(f),c[1]+l*Math.sin(f)]]};
const desl=(a,b,o)=>{const d=Math.hypot(b[0]-a[0],b[1]-a[1])||1,x=-(b[1]-a[1])/d*o,y=(b[0]-a[0])/d*o;return[[a[0]+x,a[1]+y],[b[0]+x,b[1]+y]]};
const meio=(a,b,t)=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
/* aparelhos */
const disco=(p,r=10)=>ci(p,r,'ed')+ci(p,2.2,'ef'),
halt=(p,g=0)=>`<g transform="translate(${n1(p[0])} ${n1(p[1])}) rotate(${g})"><path class="el" stroke-width="3" d="M-6 0H6"/><rect class="ec" x="-9.5" y="-4.5" width="5" height="9" rx="1.6"/><rect class="ec" x="4.5" y="-4.5" width="5" height="9" rx="1.6"/></g>`,
est=(a,b)=>ln([a,b],'ep',6),pe=(...p)=>ln(p,'el',3),cabo=(...p)=>ln(p,'ek',1.6),chao=(y=93)=>ln([[6,y],[94,y]],'ek',1.6),
pilha=(x,y=8)=>`<rect class="ec2" x="${x}" y="${y}" width="10" height="${92-y}" rx="2.5"/>`+[0,1,2].map(i=>ln([[x+2.5,60+i*8],[x+7.5,60+i*8]],'ev',1.6)).join(''),
rolo=p=>ci(p,4,'ec'),barraF=(l,r,y,d=9)=>ln([[l,y],[r,y]],'el',3)+[l+3,r-3].map(x=>`<rect class="ec" x="${n1(x-2.5)}" y="${n1(y-d)}" width="5" height="${d*2}" rx="2"/>`).join('');
const banco=(x1,x2,y=69)=>est([x1,y],[x2,y])+pe([x1+6,y+3],[x1+6,92])+pe([x2-5,y+3],[x2-5,92]);
const assento=(x,y,g=0,c=26)=>{const r=g*Math.PI/180;return est([x-7,y],[x+12,y])+est([x-8,y-3],[x-8+Math.sin(r)*c,y-3-Math.cos(r)*c])+pe([x+2,y+3],[x+2,92])+pe([x-8,92],[x+12,92])};
const TR=27,BR=14,PN=20.1;
function lado(E,t){const A=E.a,B={...A,...E.b},g=k=>mix(A[k],B[k],t),q=g('q'),a=g('t')*Math.PI/180,o=[q[0]+TR*Math.sin(a),q[1]-TR*Math.cos(a)],h=a+(g('h')||0)*Math.PI/180,cab=[o[0]+11.5*Math.sin(h),o[1]-11.5*Math.cos(h)];
 const arc=E.arc||'',omb=V=>{const r=V.t*Math.PI/180;return[V.q[0]+TR*Math.sin(r),V.q[1]-TR*Math.cos(r)]},gira=s=>{const r=2*Math.PI*t+s;return[E.giro[0]+E.giro[2]*Math.cos(r),E.giro[1]+E.giro[2]*Math.sin(r)]},
 [co,m]=arc.includes('m')?arco(omb(A),A.m,omb(B),B.m,o,t,BR,1):junta(o,g('m'),BR,BR,1),[jo,p]=arc.includes('p')?arco(A.q,A.p,B.q,B.p,q,t,PN,-1):junta(q,E.giro?gira(0):g('p'),PN,PN,-1);
 const pe2=(p,f)=>{const r=(f||0)*Math.PI/180;return[p[0]+7*Math.cos(r),p[1]+7*Math.sin(r)]};
 const P={q,o,cab,co,m,jo,p,t,pt:pe2(p,g('f'))};let s=E.e?.(P)||'';
 if(A.m2){const[c2,m2]=arc.includes('m')?arco(omb(A),A.m2,omb(B),B.m2??A.m2,o,t,BR,1):junta(o,g('m2'),BR,BR,1);s+=ln([o,c2,m2],'b2',6);P.m2=m2}
 if(A.p2){const[j2,p2]=junta(q,E.giro?gira(Math.PI):g('p2'),PN,PN,-1);s+=ln([q,j2,p2,pe2(p2,g('f2')??g('f'))],'b2',7);P.p2=p2}
 s+=E.e2?.(P)||'';
 const M=E.m,pei=meio(q,o,.52);
 s+=ln([q,o],'b',11)+ci(cab,6.8,'b');
 if(M==='peito')s+=ln(desl(meio(q,o,.6),meio(q,o,.98),E.cos?-2.6:2.6),'m',6);if(M==='costas')s+=ln(desl(pei,meio(q,o,.95),-2.8),'m',6);if(M==='abd')s+=ln(desl(meio(q,o,.12),pei,2.8),'m',5.5);if(M==='lombar')s+=ln(desl(meio(q,o,.05),meio(q,o,.45),-2.8),'m',5.5);
 s+=ln([q,jo],'ha',11.5)+ln([q,jo],'b',9)+ln([jo,p],'b',7)+ln([p,P.pt],'b',5);
 const cx=meio(q,jo,.15),cy=meio(q,jo,.88);if(M==='quad')s+=ln(desl(cx,cy,-1.9),'m',5.2);if(M==='post')s+=ln(desl(cx,cy,1.9),'m',5.2);if(M==='glut')s+=ci(desl(q,meio(q,jo,.3),2)[0],5.2,'m');if(M==='pant')s+=ln(desl(meio(jo,p,.15),meio(jo,p,.62),1.4),'m',5);
 s+=E.f?.(P)||'';
 s+=ln([o,co,m],'ha',9.5)+ln([o,co,m],'b',6.8);const bs=E.bs??1;if(M==='bic')s+=ln(desl(meio(o,co,.15),meio(o,co,.95),-1.3*bs),'m',4.6);if(M==='tri')s+=ln(desl(meio(o,co,.1),meio(o,co,.95),1.3*bs),'m',4.6);if(M==='ombro')s+=ci(o,4.6,'m');
 return s+(E.g?.(P)||'')}
function frente(E,t){const A=E.a,B={...A,...E.b},g=k=>mix(A[k],B[k],t),y=g('y')??24,X=g('x')??50,q=y+(g('alt')??26),P={y,q,X,m:g('m'),p:g('p'),t};let s=E.e?.(P)||'',fr='';
 for(const d of[-1,1]){const V=v=>[X+d*v[0],v[1]],o=[X+d*9.5,y+1.5],h=[X+d*5,q];const jo=A.jx?V(g('jx')):null,k=jo||junta(h,V(g('p')),PN,PN,(A.j??1)*-d)[0],p=V(g('p'));
  s+=ln([h,k],'b',9)+ln([k,p],'b',7)+ln([p,[p[0]+d*3.5,p[1]+1]],'b',5);if(E.m==='quad')s+=ln([meio(h,k,.2),meio(h,k,.85)],'m',5);if(E.m==='glut'||E.m==='abdu')s+=ci([h[0]+d*2,h[1]+1],4.6,'m');if(E.m==='pant')s+=ln([meio(k,p,.15),meio(k,p,.6)],'m',4.5);
  let c,m=V(g('m'));if(A.cx)c=V(g('cx'));else if(E.arc){const O=Y=>[X+d*9.5,Y+1.5];[c,m]=arco(O(A.y??24),V(A.m),O(B.y??24),V(B.m),o,t,BR,(A.c??1)*d)}else[c,m]=junta(o,m,BR,BR,(A.c??1)*d);P[d<0?'me':'md']=m;P[d<0?'ce':'cd']=c;
  fr+=ln([o,c,m],'ha',9.5)+ln([o,c,m],'b',6.8);if(E.m==='bic'||E.m==='tri')fr+=ln([meio(o,c,.15),meio(o,c,.9)],'m',4.4);if(E.m==='ombro')fr+=ci(o,4.8,'m')}
 s+=`<path class="b" stroke-width="6" d="M${X-8} ${n1(y+2)}L${X+8} ${n1(y+2)}L${X+5} ${n1(q)}L${X-5} ${n1(q)}z" style="fill:var(--fb)"/>`+ci([X,y-11],6.8,'b');
 if(E.m==='peito')s+=[-1,1].map(d=>`<rect class="m" x="${X+(d<0?-8.5:.8)}" y="${n1(y+3)}" width="7.7" height="8.5" rx="3" style="fill:var(--fm);stroke:none"/>`).join('');
 if(E.m==='costas')s+=`<path d="M${X-9} ${n1(y+5)}L${X-1} ${n1(y+8)}V${n1(y+21)}zM${X+9} ${n1(y+5)}L${X+1} ${n1(y+8)}V${n1(y+21)}z" style="fill:var(--fm);stroke:var(--fm);stroke-width:2;stroke-linejoin:round"/>`;
 if(E.m==='trap')s+=`<path d="M${X-8} ${n1(y+.5)}L${X} ${n1(y-4)}L${X+8} ${n1(y+.5)}L${X} ${n1(y+11)}z" style="fill:var(--fm);stroke:var(--fm);stroke-width:2;stroke-linejoin:round"/>`;
 if(E.m==='abd')s+=`<rect x="${X-4}" y="${n1(y+10)}" width="8" height="15" rx="3" style="fill:var(--fm)"/>`;
 return s+(E.f?.(P)||'')+fr+(E.g?.(P)||'')}
const EM={q:[44,50],t:0,p:[44,90]},DEIT={q:[58,60],t:-90,p:[78,88],m:[33,52]},SF={y:44,alt:22,jx:[13,70],p:[13,89]};
const supDe=(n,a,b,x)=>({n,v:'l',m:'peito',a:{...DEIT,...a},b,...x});
export const FIG={
'supino-reto-barra':supDe('Supino reto com barra',{},{m:[31,33]},{e:()=>banco(18,64),g:P=>disco(P.m,11)}),
'supino-inclinado-barra':supDe('Supino inclinado com barra',{q:[50,66],t:-48,p:[71,88],m:[44,40]},{m:[37,21]},{e:()=>est([24,39],[46,73])+est([48,75],[60,75])+pe([50,78],[50,92])+pe([32,56],[26,92]),g:P=>disco(P.m,11)}),
'supino-inclinado-halteres':supDe('Supino inclinado com halteres',{q:[50,66],t:-48,p:[71,88],m:[46,42]},{m:[37,21]},{e:()=>est([24,39],[46,73])+est([48,75],[60,75])+pe([50,78],[50,92])+pe([32,56],[26,92]),g:P=>halt(P.m)}),
'supino-declinado-barra':supDe('Supino declinado com barra',{q:[58,52],t:-108,p:[81,71],m:[34,50]},{m:[33,32]},{e:()=>est([22,70],[62,57])+pe([30,70],[30,92])+pe([58,62],[58,92])+pe([74,76],[74,92])+pe([58,76],[74,76])+rolo([75,64]),g:P=>disco(P.m,11)}),
'supino-reto-maquina':{n:'Supino na máquina',v:'l',m:'peito',a:{q:[36,62],t:0,p:[58,88],m:[48,42]},b:{m:[63,38]},e:P=>pilha(8)+assento(34,71)+pe([18,14],[58,14],[P.m[0]+3,P.m[1]]),g:P=>ln([[P.m[0]+1,P.m[1]-5],[P.m[0]+1,P.m[1]+5]],'el',4)},
'crucifixo-maquina':{n:'Crucifixo na máquina',v:'f',m:'peito',a:{...SF,m:[36,45],cx:[23,48]},b:{m:[4,47],cx:[17,53]},k:0,g:P=>[P.me,P.md].map(m=>pe([50,8],[m[0],8],[m[0],m[1]+9])).join(''),e:()=>`<rect class="ec2" x="38" y="22" width="24" height="46" rx="4"/>`+ln([[50,6],[50,22]],'el',3),f:P=>est([38,73],[62,73])},
'crossover-polia-alta':{n:'Crossover no cabo',v:'f',m:'peito',arc:'m',a:{m:[36,17],p:[8,90],c:-1},b:{m:[5,50]},k:0,e:()=>pilha(0)+pilha(90),f:P=>cabo([10,12],P.me)+cabo([90,12],P.md)},
'crucifixo-reto-halteres':{n:'Crucifixo com halteres',v:'f',m:'peito',a:{y:36,alt:26,m:[36,36],cx:[23,40],jx:[14,72],p:[14,90]},b:{m:[5,44],cx:[17,46]},k:0,e:()=>`<rect class="ep2" x="36" y="12" width="28" height="60" rx="5"/>`,g:P=>halt(P.me,90)+halt(P.md,90)},
'flexao-bracos':{n:'Flexão de braços',v:'l',m:'peito',cos:0,a:{q:[52,76],t:84,h:-8,p:[12,86],m:[76,90],f:80},b:{q:[50,70],t:68},k:.9,e:()=>chao()},
'mergulho-paralelas-peito':{n:'Mergulho nas paralelas',v:'l',m:'peito',a:{q:[42,56],t:22,m:[52,54],p:[26,78],f:60},b:{q:[46,48],t:8},k:.1,e:()=>pe([30,56],[80,56])+pe([36,56],[36,92])+pe([74,56],[74,92])},
'puxada-frente-aberta':{n:'Puxada frontal',v:'f',m:'costas',a:{...SF,m:[26,22]},b:{m:[25,36]},k:0,e:P=>cabo([50,2],[50,P.m[1]-3])+est([38,73],[62,73])+pe([50,76],[50,92]),g:P=>ln([[19,P.m[1]+3],[25,P.m[1]],[75,P.m[1]],[81,P.m[1]+3]],'el',3.5)},
'barra-fixa-pronada':{n:'Barra fixa',v:'f',m:'costas',esc:.9,a:{y:38,m:[20,12],p:[5,96],jx:[6,82],alt:25},b:{y:24,p:[5,84],jx:[6,69]},k:.3,e:()=>pe([8,94],[8,12],[92,12],[92,94])},
'remada-baixa-triangulo':{n:'Remada baixa no cabo',v:'l',m:'costas',a:{q:[30,68],t:12,p:[68,74],m:[60,50],f:-80},b:{t:-6,m:[43,53]},k:.7,e:()=>pilha(84)+est([18,78],[46,78])+pe([26,80],[26,92])+pe([72,64],[78,88]),g:P=>cabo(P.m,[84,54])+rolo(P.m)},
'remada-maquina-sentado':{n:'Remada aberta na máquina',v:'l',m:'costas',a:{q:[32,64],t:2,p:[56,88],m:[60,40]},b:{m:[42,44]},k:.6,e:P=>pilha(82)+est([22,73],[42,73])+pe([32,76],[32,92],[82,92])+est([47,36],[47,54])+pe([47,54],[47,74],[82,74]),g:P=>pe(P.m,[82,P.m[1]-4])+rolo(P.m)},
'remada-curvada-pronada':{n:'Remada curvada com barra',v:'l',m:'costas',a:{q:[32,52],t:62,h:-12,p:[40,90],m:[56,66]},b:{m:[48,55]},k:.5,e:()=>chao(),g:P=>disco(P.m,11)},
'remada-unilateral-halter':{n:'Remada unilateral com halter',v:'l',m:'costas',a:{q:[34,50],t:74,h:-12,p:[28,90],m:[58,68],m2:[72,66],p2:[18,68],f2:90},b:{m:[48,56]},k:.8,e:()=>banco(14,86,74),g:P=>halt(P.m)},
'levantamento-terra':{n:'Levantamento terra',v:'l',m:'lombar',a:{q:[30,62],t:52,h:-14,p:[42,90],m:[50,74]},b:{q:[44,50],t:0,m:[48,51]},k:.12,e:()=>chao(),g:P=>disco([P.m[0],P.m[1]+3],13)},
'stiff-barra':{n:'Stiff com barra',v:'l',m:'post',a:{q:[44,50],t:0,p:[44,90],m:[48,51]},b:{q:[34,51],t:80,h:-10,m:[60,73]},k:1,e:()=>chao(),g:P=>disco(P.m,10)},
'encolhimento-halteres':{n:'Encolhimento com halteres',v:'f',m:'trap',a:{y:27,alt:26,m:[16,55],p:[7,93],c:-1},b:{y:23,alt:30,m:[16,51]},k:.5,g:P=>halt(P.me,90)+halt(P.md,90)},
'face-pull':{n:'Face pull',v:'l',m:'ombro',a:{...EM,q:[34,50],p:[34,90],m:[60,18],p2:[24,90]},b:{m:[45,11]},k:.6,e:()=>pilha(84),g:P=>cabo(P.m,[84,16])},
'desenvolvimento-halteres':{n:'Desenvolvimento com halteres',v:'f',m:'ombro',a:{...SF,m:[25,32]},b:{m:[17,17]},k:.6,e:()=>`<rect class="ep2" x="38" y="38" width="24" height="34" rx="4"/>`+est([38,73],[62,73]),g:P=>halt(P.me)+halt(P.md)},
'desenvolvimento-maquina':{n:'Desenvolvimento na máquina',v:'l',m:'ombro',a:{q:[38,66],t:0,p:[60,88],m:[49,32]},b:{m:[46,13]},k:.6,e:P=>pilha(6)+assento(36,75)+pe([14,24],[34,P.m[1]],[P.m[0]+6,P.m[1]]),g:P=>rolo(P.m)},
'desenvolvimento-militar':{n:'Desenvolvimento com barra',v:'f',m:'ombro',esc:.88,a:{y:32,m:[19,28],p:[7,96],alt:24},b:{m:[18,7]},k:1,g:P=>barraF(12,88,P.m[1],8)},
'elevacao-lateral-halteres':{n:'Elevação lateral',v:'f',m:'ombro',arc:'m',a:{m:[15,52],p:[7,90],c:-1},b:{m:[37,25]},k:.95,g:P=>halt(P.me)+halt(P.md)},
'elevacao-frontal-halteres':{n:'Elevação frontal',v:'l',m:'ombro',arc:'m',a:{...EM,m:[49,51]},b:{m:[72,24]},k:.95,g:P=>halt(P.m)},
'rosca-direta-barra':{n:'Rosca direta com barra',v:'l',m:'bic',arc:'m',a:{...EM,m:[50,50]},b:{m:[61,29]},k:.8,g:P=>disco(P.m,9)},
'rosca-alternada':{n:'Rosca alternada com halteres',v:'l',m:'bic',arc:'m',a:{...EM,m:[49,51],m2:[56,28]},b:{m:[60,30],m2:[49,51]},k:.9,e2:P=>halt(P.m2),g:P=>halt(P.m)},
'rosca-scott-barra':{n:'Rosca Scott com barra',v:'l',m:'bic',arc:'m',a:{q:[32,64],t:16,p:[50,88],m:[62,60]},b:{m:[58,36]},k:.55,e:()=>est([22,73],[40,73])+pe([31,76],[31,92],[56,92],[56,60])+est([44,46],[60,64]),g:P=>disco(P.m,9)},
'triceps-corda':{n:'Tríceps na corda',v:'l',m:'tri',arc:'m',a:{...EM,q:[38,50],p:[38,90],t:8,m:[56,36]},b:{m:[48,52]},k:.55,e:()=>pilha(82)+pe([60,8],[84,8]),g:P=>cabo([62,9],[P.m[0]+4,P.m[1]-8])+ln([[P.m[0]-3,P.m[1]+5],[P.m[0]+4,P.m[1]-8],[P.m[0]+7,P.m[1]+4]],'el',3)},
'triceps-polia-barra':{n:'Tríceps na barra',v:'l',m:'tri',arc:'m',a:{...EM,q:[38,50],p:[38,90],t:8,m:[56,36]},b:{m:[48,52]},k:.55,e:()=>pilha(82)+pe([60,8],[84,8]),g:P=>cabo([62,9],P.m)+ln([[P.m[0]-6,P.m[1]+3],[P.m[0]+7,P.m[1]-3]],'el',4)},
'triceps-testa-barra':{n:'Tríceps testa com barra',v:'l',m:'tri',arc:'m',a:{...DEIT,m:[18,44]},b:{m:[32,32]},k:.1,e:()=>banco(14,64),g:P=>disco(P.m,8)},
'triceps-frances-halter':{n:'Tríceps francês com halter',v:'l',m:'tri',esc:.82,arc:'m',a:{...EM,m:[30,20]},b:{m:[46,-4]},k:.05,g:P=>halt(P.m,90)},
'triceps-banco':{n:'Tríceps no banco',v:'l',m:'tri',a:{q:[46,74],t:-4,p:[84,88],m:[34,62],f:-60},b:{q:[46,62]},k:.1,e:()=>est([14,66],[36,66])+pe([18,69],[18,92])+pe([32,69],[32,92])+chao()},
'agachamento-livre':{n:'Agachamento livre',v:'l',m:'quad',a:{...EM,m:[50,30]},b:{q:[30,66],t:36,h:-14,p:[44,90],m:[53,50]},k:.95,e:()=>chao(),e2:P=>disco([P.o[0]-5,P.o[1]+1],12)},
'agachamento-hack':{n:'Hack machine',v:'l',m:'quad',a:{q:[46,52],t:-28,p:[64,86],m:[38,40],f:-20},b:{q:[54,66],m:[46,54]},k:.8,e:P=>pe([12,8],[58,92])+pe([58,92],[82,84])+est([P.q[0]-9,P.q[1]+3],[P.o[0]-8,P.o[1]]),g:P=>rolo([P.o[0]+5,P.o[1]-5])},
'leg-press-45':{n:'Leg press 45°',v:'l',m:'quad',a:{q:[35,74],t:-38,p:[52,50],m:[33,80],f:-45},b:{p:[62,44]},k:.35,e:P=>est([10,55],[26,81])+est([26,83],[40,83])+pe([33,86],[33,92],[92,92])+pe([46,90],[94,32]),g:P=>ln([[P.p[0]-7,P.p[1]-13],[P.p[0]+15,P.p[1]+9]],'el',5)+disco([P.p[0]+16,P.p[1]-8],10)},
'cadeira-extensora':{n:'Cadeira extensora',v:'l',m:'quad',arc:'p',a:{q:[34,58],t:-8,p:[54,78],m:[34,64],f:0},b:{p:[73,52],f:-50},k:.9,e:()=>pilha(4)+assento(32,67),g:P=>rolo([P.p[0]+1,P.p[1]-5])+pe([54,66],[P.p[0]+1,P.p[1]-4])},
'cadeira-flexora':{n:'Cadeira flexora',v:'l',m:'post',arc:'p',a:{q:[34,58],t:-8,p:[74,54],m:[34,64],f:-60},b:{p:[50,78],f:20},k:.75,e:()=>pilha(4)+assento(32,67)+est([48,48],[56,48]),g:P=>rolo([P.p[0]-4,P.p[1]+4])},
'mesa-flexora':{n:'Mesa flexora',v:'l',m:'post',arc:'p',a:{q:[50,58],t:90,h:-8,p:[10,58],m:[84,74],f:90},b:{p:[24,38],f:165},k:.8,e:()=>banco(28,82,67),g:P=>rolo([P.p[0]-(P.pt[0]-P.p[0])*.85,P.p[1]-(P.pt[1]-P.p[1])*.85])},
'elevacao-pelvica-barra':{n:'Elevação pélvica com barra',v:'l',m:'glut',a:{q:[50,78],t:-62,p:[78,88],m:[47,70]},b:{q:[53,59],t:-92,m:[50,54]},k:1,e:()=>est([12,70],[30,70])+pe([16,73],[16,92])+pe([27,73],[27,92])+chao(),f:P=>disco([P.q[0]+1,P.q[1]-9],10)},
'afundo-halteres':{n:'Afundo com halteres',v:'l',m:'quad',a:{q:[46,52],t:0,p:[62,90],m:[46,56],p2:[28,88],f2:40},b:{q:[46,66],m:[46,70],p2:[16,84]},k:.95,e:()=>chao(),g:P=>halt(P.m)},
'agachamento-bulgaro':{n:'Agachamento búlgaro',v:'l',m:'glut',a:{q:[50,54],t:6,p:[60,90],m:[52,60],p2:[18,68],f2:150},b:{q:[46,64],t:14,m:[52,70]},k:.9,e:()=>est([6,73],[24,73])+pe([10,76],[10,92])+pe([20,76],[20,92])+chao(),g:P=>halt(P.m)},
'cadeira-abdutora':{n:'Cadeira abdutora',v:'f',m:'abdu',a:{y:36,alt:26,jx:[7,66],p:[7,88],m:[16,62],c:-1},b:{jx:[23,64],p:[25,86]},k:1,e:()=>`<rect class="ep2" x="38" y="26" width="24" height="42" rx="4"/>`+est([36,69],[64,69]),g:P=>{const d=mix(7,23,P.t)+7;return ln([[50-d,58],[50-d-1,72]],'ep',5)+ln([[50+d,58],[50+d+1,72]],'ep',5)}},
'panturrilha-em-pe-maquina':{n:'Panturrilha em pé',v:'l',m:'pant',esc:.9,a:{q:[42,48],t:0,p:[42,87],m:[54,26],f:8},b:{q:[42,41],p:[42,80],f:52,m:[54,19]},k:1,e:()=>pilha(78)+pe([44,88],[60,88],[60,92])+chao(),g:P=>est([P.o[0]-6,P.o[1]-3],[P.o[0]+6,P.o[1]-3])+pe([P.o[0]+6,P.o[1]-3],[80,P.o[1]-3])},
'panturrilha-sentado':{n:'Panturrilha sentado',v:'l',m:'pant',a:{q:[32,60],t:0,p:[54,84],m:[50,52],f:8},b:{p:[53,79],f:48},k:1,e:()=>est([20,69],[42,69])+pe([30,72],[30,92],[74,92])+pe([56,88],[70,88],[70,92]),g:P=>est([P.jo[0]-6,P.jo[1]-7],[P.jo[0]+5,P.jo[1]-7])+pe([P.jo[0]+5,P.jo[1]-7],[74,56],[74,92])+disco([76,54],8)},
'abdominal-supra':{n:'Abdominal no chão',v:'l',m:'abd',a:{q:[50,82],t:-88,p:[78,88],m:[16,74],h:6},b:{t:-58,h:14,m:[28,58]},k:1,e:()=>chao()},
'prancha':{n:'Prancha',v:'l',m:'abd',a:{q:[48,72],t:82,h:-4,p:[8,84],m:[88,88],f:80},b:{},e:()=>chao()},
'elevacao-pernas-barra':{n:'Elevação de pernas na barra',v:'l',m:'abd',esc:.9,arc:'p',a:{q:[42,56],t:0,p:[42,96],m:[42,2],f:40},b:{p:[81,47],t:-6,f:-80},k:.95,e:()=>pe([20,94],[20,2],[60,2]),g:P=>rolo([P.m[0],2])},
'kettlebell-swing':{n:'Kettlebell swing',v:'l',m:'glut',arc:'m',a:{q:[32,58],t:58,h:-12,p:[44,90],m:[36,62]},b:{q:[44,50],t:0,m:[72,26]},k:.95,e:()=>chao(),g:P=>{const x=mix(P.m[0]-6,P.m[0]+9,P.t),y=mix(P.m[1]+6,P.m[1],P.t);return pe(P.m,[x,y])+ci([x,y],6.5,'ec')}},
'esteira-corrida':{n:'Corrida na esteira',v:'l',m:'',esc:.92,a:{q:[44,46],t:10,p:[64,78],m:[60,36],m2:[34,42],p2:[16,66],f:-10,f2:60},b:{p:[24,72],p2:[60,80],m:[36,44],m2:[60,34],f:50,f2:-10},k:0,e:()=>ln([[12,90],[84,86]],'ep',6)+pe([84,86],[78,34],[66,32])},
'bicicleta-ergometrica':{n:'Bicicleta ergométrica',v:'l',m:'quad',giro:[53,74,8],a:{q:[34,46],t:28,h:-14,p:[46,82],m:[68,38],p2:[56,68]},b:{p:[56,68],p2:[46,82]},k:.2,e:()=>est([26,54],[40,54])+pe([34,56],[38,88])+ci([66,74],13,'ed')+pe([50,74],[66,74],[68,40],[74,38])+pe([24,92],[84,92])}};
const figura=(k,t)=>{const E=FIG[k],s=(E.v==='f'?frente:lado)(E,t??E.k??1);return E.esc?`<g transform="translate(${50-50*E.esc} ${94-94*E.esc}) scale(${E.esc})">${s}</g>`:s};
export const desenho=(k,t)=>`<svg class="fg" viewBox="2 2 96 96" aria-hidden="true">${figura(k,t)}</svg>`;
