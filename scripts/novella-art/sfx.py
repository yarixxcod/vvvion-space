import numpy as np
from scipy.signal import butter,sosfilt,lfilter
from music import save,SR
R=np.random.RandomState(3)
T=lambda d:np.arange(int(d*SR))/SR
def nz(d): return R.randn(int(d*SR))
def bp(x,lo,hi,o=2): return sosfilt(butter(o,[lo/(SR/2),min(hi,SR/2-100)/(SR/2)],'band',output='sos'),x)
def lp(x,f,o=2): return sosfilt(butter(o,f/(SR/2),'low',output='sos'),x)
def env(t,a,d,p=1.): return np.minimum(t/a,1)*np.exp(-np.maximum(t-a,0)/d)**p
def room(x,k=.25,n=5): 
    y=np.concatenate([x,np.zeros(int(.6*SR))]);o=y.copy()
    for i,(d,g) in enumerate([(.031,.5),(.047,.42),(.071,.34),(.103,.26),(.149,.2),(.211,.13)]):
        s=int(d*SR);o[s:]+=lp(y,3800)[:-s]*g*k*2
    return o
def put(a,b,at,g=1.): i=int(at*SR);n=min(len(b),len(a)-i);a[i:i+n]+=b[:n]*g
def out(n,x,peak=.8,rate='64k'): x=x/np.abs(x).max()*peak; k=int(.004*SR);w=np.linspace(0,1,k);w=w[:,None] if x.ndim>1 else w;x[:k]*=w;x[-k:]*=w[::-1]; save(n,x,rate); print(n,round(len(x)/SR,2))
def stereo(l,r): return np.stack([l,r],1)
def loop(f,L,x=1.0):
    a=f(L+x+2); s=int(SR); a=a[s//2:]; n=int(L*SR);k=int(x*SR); w=np.linspace(0,1,k)
    b=a[:n].copy(); b[:k]=a[:k]*np.sqrt(w)+a[n:n+k]*np.sqrt(1-w); return np.concatenate([b[-SR//2:],b,b[:SR*3//2]])
# rain
def rain(d,den,low):
    x=bp(nz(d),700,9000,1)*.28+lp(nz(d),420)*low; m=1+.12*lp(nz(d),.6)*60; x*=np.clip(m,.6,1.5)
    for _ in range(int(den*d)):
        f=R.uniform(1400,6500);t=T(.03);put(x,np.sin(2*np.pi*f*t*(1+t*4))*np.exp(-t/.006),R.uniform(0,d-.05),R.uniform(.05,.4))
    return x
out('a-rain',stereo(loop(lambda d:rain(d,22,.35),14),loop(lambda d:rain(d,22,.35),14)),.5,'72k')
out('a-storm',stereo(loop(lambda d:rain(d,55,1.1),14),loop(lambda d:rain(d,55,1.1),14)),.65,'72k')
def crowd(d):
    x=np.zeros(int(d*SR))
    for _ in range(int(d*9)):
        L=R.uniform(.25,.9);t=T(L);f0=R.choice([110,130,195,220])*R.uniform(.9,1.15);s=sum(np.sin(2*np.pi*f0*k*t+R.rand()*6)/k for k in range(1,9))*np.sin(np.pi*t/L)**2*(1+.6*np.sin(2*np.pi*R.uniform(3,6)*t));put(x,bp(s,300,1500),R.uniform(0,d-1),R.uniform(.1,.35))
    for _ in range(int(d*.5)):
        t=T(.5);f=R.uniform(2600,4200);put(x,sum(np.sin(2*np.pi*f*k*t)*np.exp(-t/(.12/k)) for k in(1,1.52,2.3)),R.uniform(0,d-1),.08)
    return lp(x,3200)+lp(nz(d),500)*.04
out('a-gala',stereo(loop(crowd,13),loop(crowd,13)),.4,'64k')
t=T(4.5);out('s-thunder',room((lp(nz(4.5),95,1)*(np.exp(-t/1.5)*np.minimum(t/.08,1))*(1+.7*np.sin(2*np.pi*1.7*t)*np.exp(-t))+.35*bp(nz(4.5),90,700)*np.exp(-t/.5)),.4),.9)
def step(hard=1.):
    t=T(.16);return bp(nz(.16),180,1500)*np.exp(-t/.018)*.9+np.sin(2*np.pi*(95-120*t)*t)*np.exp(-t/.03)*.9+bp(nz(.16),2200,6500)*np.exp(-t/.007)*.35*hard
def walk(n,gap,hard,res):
    x=np.zeros(int((n*gap+.5)*SR));
    for i in range(n): put(x,step(hard),.02+i*gap+R.uniform(-.012,.012),(1,.82)[i%2]*R.uniform(.85,1)); put(x,step(hard)*.6,.02+i*gap+.055,.5)
    return room(x,res)
out('s-steps',walk(4,.46,.9,.35),.7);out('s-run',walk(8,.235,1.2,.6),.8)
x=np.zeros(int(1.4*SR))
for i in range(3):
    t=T(.25);put(x,np.sin(2*np.pi*130*t)*np.exp(-t/.035)+.6*np.sin(2*np.pi*310*t)*np.exp(-t/.02)+bp(nz(.25),300,2200)*np.exp(-t/.012)*.8,.03+i*.27)
out('s-knock',room(x,.3),.9)
x=np.zeros(int(1.5*SR))
for i in range(2): t=T(.42);put(x,(np.sign(np.sin(2*np.pi*152*t))*.4+np.sin(2*np.pi*304*t)*.3)*np.minimum(t/.02,1)*np.minimum((.42-t)/.03,1)*(1+.3*np.sin(2*np.pi*23*t)),.02+i*.62)
out('s-phone',lp(x,2400),.5)
x=np.zeros(int(3.4*SR))
for i in range(4):
    for d,g in((0,1),(.19,.72)): t=T(.22);put(x,np.sin(2*np.pi*(62-70*t)*t)*np.exp(-t/.06)*np.minimum(t/.006,1),.03+i*.83+d,g)
out('s-heart',lp(x,300),.9)
x=np.zeros(int(.34*SR));
for a,g in((.01,1),(.075,.8),(.09,.5)): t=T(.05);put(x,bp(nz(.05),1500,9000)*np.exp(-t/.006),a,g)
t=T(.2);put(x,bp(nz(.2),3000,9000)*np.exp(-t/.05)*.15,.02);out('s-shutter',x,.7)
def bell(f,d,p=((1,1),(2.01,.5),(3.02,.25),(4.7,.12))): t=T(d);return sum(np.sin(2*np.pi*f*k*t)*g*np.exp(-t*(1.2+k)/d*1.6) for k,g in p)*np.minimum(t/.003,1)
x=np.zeros(int(.8*SR));[put(x,bell(f,.6),a,g) for f,a,g in((1318,.0,.7),(1760,.075,.9),(2637,.15,.6))];out('s-coin',x,.5)
x=np.zeros(int(1.4*SR));[put(x,bell(f,1.0),a,g) for f,a,g in((587,.0,.6),(880,.11,.7),(1174,.22,.7))];out('s-stat',room(x,.3),.42)
x=np.zeros(int(2.6*SR));[put(x,bell(f,1.8),a,.7) for f,a in((440,0),(554,.12),(659,.24),(880,.36),(1108,.52))];out('s-win',room(x,.4),.5)
t=T(.06);out('s-tap',np.sin(2*np.pi*620*t)*np.exp(-t/.012)+bp(nz(.06),1500,5000)*np.exp(-t/.004)*.2,.28)
t=T(.42);out('s-page',bp(nz(.42),1200,7500)*np.sin(np.pi*np.clip(t/.42,0,1))**1.4*(1+.8*np.sin(2*np.pi*19*t)),.35)
t=T(.7);out('s-silk',bp(nz(.7),1800,8000,1)*np.sin(np.pi*t/.7)**2*(1+.5*lp(nz(.7),9)*20),.3)
x=np.zeros(int(1.3*SR));[put(x,bell(f,.9,((1,1),(2.76,.6),(5.4,.3))),a,g) for f,a,g in((2350,.02,.8),(2790,.05,.6))];out('s-glass',room(x,.25),.4)
x=np.zeros(int(1.0*SR));[put(x,bp(nz(.05),900,4200)*np.exp(-T(.05)/.006),a,g) for a,g in((.02,.7),(.14,.5),(.2,.5),(.42,1),(.46,.8))];t=T(.2);put(x,np.sin(2*np.pi*180*t)*np.exp(-t/.03),.42,.7);out('s-lock',room(x,.2),.7)
x=np.zeros(int(1.8*SR));
for i in range(26): f=R.uniform(350,1300);t=T(.09);put(x,np.sin(2*np.pi*f*t*(1+t*5))*np.exp(-t/.025),abs(R.normal(.2,.35))%1.6,R.uniform(.1,.5))
out('s-splash',x+np.pad(bp(nz(.8),500,5000)*np.exp(-T(.8)/.18),(0,int(1.0*SR)))[:len(x)]*.8,.5)
t=T(2.2);out('s-door',room(np.sin(2*np.pi*np.cumsum(210+60*np.sin(2*np.pi*1.1*t)+R.randn(len(t))*8)/SR)*np.sin(np.pi*t/2.2)*.25*(R.rand(len(t))*.5+.7)+np.pad(bp(nz(.3),70,600)*np.exp(-T(.3)/.05),(int(1.75*SR),int(.15*SR)+5))[:len(t)]*1.6,.35),.5)
# voices: a throat of pulses and breath through the resonances of a mouth
V={'a':(800,1180,2600),'o':(520,900,2450),'u':(340,760,2300),'e':(520,1750,2550),'m':(260,1050,2200),'h':(650,1450,2700)}
def voice(d,f0,vow,breath,amp,shift=1.):
    t=T(d);n=len(t);f=np.interp(np.linspace(0,1,n),np.linspace(0,1,len(f0)),f0)*(1+.012*np.sin(2*np.pi*5.3*t));ph=np.cumsum(f)/SR;g=(ph%1);pulse=np.where(g<.6,np.sin(np.pi*g/.6)**2,0);pulse=np.diff(pulse,prepend=0)*18
    a=np.interp(np.linspace(0,1,n),np.linspace(0,1,len(amp)),amp);b=np.interp(np.linspace(0,1,n),np.linspace(0,1,len(breath)),breath)
    src=pulse*(1-b)+R.randn(n)*b*.22;o=np.zeros(n);k=1024
    F=np.stack([np.interp(np.linspace(0,1,n),np.linspace(0,1,len(vow)),[V[v][i] for v in vow]) for i in range(3)])*shift
    for i,(bw,gn) in enumerate(((90,1.),(120,.6),(190,.3))):
        zi=np.zeros(2)
        for s in range(0,n,k):
            fr=F[i,min(s,n-1)];r=np.exp(-np.pi*bw/SR);A=[1,-2*r*np.cos(2*np.pi*fr/SR),r*r];y,zi=lfilter([(1-r)],A,src[s:s+k],zi=zi);o[s:s+k]+=y*gn
    return lp(o,5200)*a
def say(n,parts,shift,peak=.6):
    d=max(a+len(x)/SR for a,x in parts)+.05;y=np.zeros(int(d*SR)+10);[put(y,x/np.abs(x).max(),a) for a,x in parts];out(n,room(y,.12),peak)
for who,b,sh in(('f',215,1.16),('m',112,.97)):
    say(f'v-{who}-sigh',[(0,voice(.45,[b,b],['h','h'],[1,1],[0,.35,.5,.1],sh)),(.42,voice(1.1,[b*1.25,b*1.05,b*.82],['a','o','u'],[.55,.7,.97],[0,1,.6,.25,0],sh))],sh,.5)
    say(f'v-{who}-gasp',[(0,voice(.5,[b*1.3,b*1.7],['h','a'],[.93,.98],[0,.4,1,.2,0],sh))],sh,.45)
    say(f'v-{who}-laugh',[(i*.165,voice(.15,[b*(1.55-.07*i),b*(1.3-.06*i)],['h','a'],[.75,.25,.5],[0,1,.4,0],sh)*(1-.13*i)) for i in range(4 if who=='f' else 3)]+[(.72,voice(.5,[b*1.1,b*.9],['m','m'],[.4,.9],[0,.5,0],sh)*.5)],sh,.5)
    say(f'v-{who}-hum',[(0,voice(.62,[b*.98,b*1.2,b*1.02],['m','m'],[.12,.2],[0,.9,.8,0],sh))],sh,.45)
    say(f'v-{who}-breath',[(0,voice(.7,[b,b],['h','a'],[1,1],[0,.7,1,.2,0],sh)),(.85,voice(1.0,[b*1.02,b*.86],['a','o'],[.86,.98],[0,1,.5,0],sh))],sh,.42)
    say(f'v-{who}-cry',[(0,voice(.32,[b*1.35,b*1.2],['h','u'],[.7,.5],[0,1,0],sh)),(.42,voice(.25,[b*1.3,b*1.15],['h','u'],[.85,.6],[0,.8,0],sh)),(.8,voice(.8,[b*1.2,b*.85],['u','o'],[.6,.95],[0,.7,0],sh))],sh,.45)
    say(f'v-{who}-no',[(0,voice(.36,[b*1.25,b*.85],['o','a'],[.2,.4],[0,1,.7,0],sh))],sh,.5)
say('v-c-laugh',[(i*.13,voice(.12,[(420-14*i),(360-12*i)],['h','a'],[.6,.2,.4],[0,1,.4,0],1.32)*(1-.1*i)) for i in range(5)],1.3,.45)
