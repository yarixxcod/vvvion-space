"""Sounds of the alarm clock, made here from nothing: python3 scripts/alarm-sounds/make.py <folder>. Each file is a seamless circle."""
import numpy as np, subprocess, sys, wave, os
R=44100; out=sys.argv[1]
def note(f,d,a=.01,rel=.6,parts=((1,1),(2,.35),(3,.14),(4.02,.06))):
    t=np.arange(int(R*d))/R; s=sum(g*np.sin(2*np.pi*f*k*t)*np.exp(-t*(1.2+k)/rel) for k,g in parts)
    return s*np.minimum(1,t/a)
def put(x,s,at,g=1.):
    i=int(at*R); n=len(x); idx=(np.arange(len(s))+i)%n; np.add.at(x,idx,s*g)   # tails wrap around: no seam
def echo(x,d=.31,g=.35):
    y=x.copy()
    for k in range(1,5): y+=np.roll(x,int(d*k*R))*g**k
    return y
def hz(n): return 440*2**((n-69)/12)
def dawn():
    x=np.zeros(R*8)
    for at,n in [(0,64),(.5,71),(1,76),(1.5,80),(2,83),(3,80),(4,62),(4.5,69),(5,74),(5.5,78),(6,81),(7,78)]: put(x,note(hz(n),2.4,.02,1.6),at,.5)
    for at,n in [(0,40),(4,38)]: put(x,note(hz(n+12),4,.4,5,((1,1),(2,.2))),at,.35)
    return echo(x)
def bell():
    x=np.zeros(R*4); P=((1,1),(2.76,.6),(5.4,.35),(8.93,.15))
    for bar in (0,2):
        for k in range(8): put(x,note(1180 if k%2 else 980,.5,.002,.55,P),bar+k*.11,.5)
    return echo(x,.05,.3)
def pulse():
    x=np.zeros(R*4)
    for bar in range(4):
        for k in range(3): put(x,note(hz(84+(bar%2)*3),.16,.004,2.5,((1,1),(3,.25),(5,.1))),bar+k*.17,.6)
    return x
def birds():
    x=np.zeros(R*9); rng=np.random.default_rng(5)
    for _ in range(26):
        at=rng.uniform(0,9); base=rng.uniform(2300,4200); n=rng.integers(2,7); g=rng.uniform(.15,.5)
        for k in range(n):
            d=rng.uniform(.05,.12); t=np.arange(int(R*d))/R; bend=rng.uniform(-900,1200)
            put(x,np.sin(2*np.pi*(base*t+bend*t*t/d/2+18*np.sin(2*np.pi*38*t)))*np.sin(np.pi*t/d)**1.5,at+k*.14,g)
    for at,nn in [(0,69),(3,76),(6,73)]: put(x,note(hz(nn),3,.3,4,((1,1),(2,.15))),at,.18)
    return echo(x,.17,.25)
for name,make in dict(dawn=dawn,bell=bell,pulse=pulse,birds=birds).items():
    x=make(); x=x/np.abs(x).max()*.85; w=os.path.join(out,name+'.wav')
    with wave.open(w,'wb') as f: f.setnchannels(1); f.setsampwidth(2); f.setframerate(R); f.writeframes((x*32767).astype('<i2').tobytes())
    subprocess.run(['ffmpeg','-y','-loglevel','error','-i',w,'-c:a','libvorbis','-q:a','3',os.path.join(out,name+'.ogg')],check=True); subprocess.run(['ffmpeg','-y','-loglevel','error','-i',w,'-c:a','aac','-b:a','80k',os.path.join(out,name+'.m4a')],check=True); os.remove(w)
