import ctypes as C,numpy as np,subprocess,sys
f=C.CDLL('libfluidsynth.so.3');P=C.c_void_p
for n,r in dict(new_fluid_settings=P,new_fluid_synth=P).items(): getattr(f,n).restype=r
f.fluid_settings_setnum.argtypes=[P,C.c_char_p,C.c_double];f.new_fluid_synth.argtypes=[P];f.fluid_synth_sfload.argtypes=[P,C.c_char_p,C.c_int]
f.fluid_synth_program_change.argtypes=[P,C.c_int,C.c_int];f.fluid_synth_noteon.argtypes=[P,C.c_int,C.c_int,C.c_int];f.fluid_synth_noteoff.argtypes=[P,C.c_int,C.c_int];f.fluid_synth_cc.argtypes=[P,C.c_int,C.c_int,C.c_int]
f.fluid_synth_write_float.argtypes=[P,C.c_int,P,C.c_int,C.c_int,P,C.c_int,C.c_int];f.delete_fluid_synth.argtypes=[P]
SR=44100;N={'C':0,'D':2,'E':4,'F':5,'G':7,'A':9,'B':11}
def nt(s):
    v=N[s[0]];i=1
    while s[i] in '#b': v+=1 if s[i]=='#' else -1;i+=1
    return v+12*(int(s[i:])+1)
def render(name,bpm,beats,ch,ev,gain=.5,rev=(.75,.35,.7,.9)):
    """ch: {channel:(program,volume,pan,reverb)}; ev: (beat,len,note,vel,channel)"""
    st=f.new_fluid_settings();
    for k,v in {b'synth.sample-rate':SR,b'synth.gain':gain,b'synth.reverb.room-size':rev[0],b'synth.reverb.damp':rev[1],b'synth.reverb.width':rev[2],b'synth.reverb.level':rev[3]}.items(): f.fluid_settings_setnum(st,k,v)
    s=f.new_fluid_synth(st);f.fluid_synth_sfload(s,b'/usr/share/sounds/sf2/TimGM6mb.sf2',1)
    for c,(p,v,pan,r) in ch.items():
        if c!=9: f.fluid_synth_program_change(s,c,p)
        for a,b in((7,v),(10,pan),(91,r),(93,8)): f.fluid_synth_cc(s,c,a,b)
    q=60/bpm;L=int(beats*q*SR);R=np.random.RandomState(7);E=[]
    for rep in range(3):
        for b,l,n,v,c in ev:
            n=nt(n) if isinstance(n,str) else n; t=rep*L+int((b*q)*SR)+R.randint(0,500); E+=[(t,1,c,n,max(1,min(127,int(v+R.randint(-4,5))))),(t+max(2000,int(l*q*SR*.97)),0,c,n,0)]
    E.sort(key=lambda e:(e[0],e[1]));tot=3*L;out=np.zeros((tot,2),np.float32);pos=0
    def go(to):
        nonlocal pos
        if to>pos:
            b=np.zeros((to-pos)*2,np.float32);p=b.ctypes.data;f.fluid_synth_write_float(s,to-pos,p,0,2,p,1,2);out[pos:to]=b.reshape(-1,2);pos=to
    for t,on,c,n,v in E:
        if t>=tot:break
        go(t); f.fluid_synth_noteon(s,c,n,v) if on else f.fluid_synth_noteoff(s,c,n)
    go(tot);f.delete_fluid_synth(s)
    a=out[L-SR//2:2*L+SR*3//2]; a=a/np.abs(a).max()*.82; save(name,a); print(name,round(L/SR,3),'rms',round(float(20*np.log10(np.sqrt((a**2).mean()))),1)); return L/SR
def save(name,a,rate='80k'):
    a.astype('<f4').tofile('t.raw'); c=a.shape[1] if a.ndim>1 else 1
    subprocess.run(['ffmpeg','-y','-loglevel','error','-f','f32le','-ar',str(SR),'-ac',str(c),'-i','t.raw','-c:a','aac','-b:a',rate,'-movflags','+faststart',f'/tmp/vn/out/{name}.m4a'],check=True)
def chord(s): return s.split()
if __name__=='__main__':
    T={}
    # 1. Rain over the canal: a sparse piano with a small unanswered phrase, strings far behind.
    ev=[];H=[('A2','A3 C4 E4 B4'),('F2','A3 C4 F4 G4'),('C3','G3 C4 E4 D5'),('G2','B3 D4 G4 A4'),('D2','A3 D4 F4 E5'),('A2','A3 C4 E4 C5'),('E2','G#3 B3 E4 D5'),('E2','G#3 B3 D4 E5')]
    M=[('E5',0,3),('D5',3,1),('C5',4,3),('A4',7,1),('G4',8,2),('E5',10,2),('D5',12,4),('F5',16,3),('E5',19,1),('C5',20,2),('A4',22,2),('B4',24,3),('C5',27,1),('B4',28,4)]
    for r in range(2):
        for i,(b,c) in enumerate(H):
            o=r*32+i*4;ev+=[(o,4,b,46,0),(o+.0,4,b,38,1)]
            for k,n in enumerate(chord(c)): ev+=[(o+.5+k*.5,2.5,n,34+3*(k%2),0)];
            for n in chord(c)[:3]: ev+=[(o,4,n,30,1)]
            if i%2: ev+=[(o+2.5,1.4,chord(c)[2],30,0)]
        for n,b,l in M: ev+=[(r*32+b,l,n,60 if r==0 else 54,0)]+([(r*32+b,l,n,34,2)] if r else [])
    T['m-rain']=render('m-rain',66,64,{0:(0,105,60,70),1:(48,58,74,90),2:(42,70,45,90)},ev)
    # 2. Tea and lamps: nylon guitar and piano.
    ev=[];H=[('F2','C4 E4 A4'),('D2','C4 F4 A4'),('Bb2','D4 F4 A4'),('C3','Bb3 E4 G4'),('A2','C4 E4 G4'),('D3','C4 F4 A4'),('G2','Bb3 D4 F4'),('C3','Bb3 E4 A4')]
    M=[('A4',1,1),('C5',2,1.5),('A4',3.5,.5),('G4',4,2),('F4',6.5,.5),('G4',7,1),('A4',8,2.5),('D5',10.5,.5),('C5',11,1),('Bb4',12,2),('G4',14,2),('E5',16,1.5),('D5',17.5,.5),('C5',18,2),('A4',20,1.5),('C5',21.5,.5),('A4',22,2),('Bb4',24,1),('A4',25,1),('F4',26,2),('G4',28,4)]
    for r in range(2):
        for i,(b,c) in enumerate(H):
            o=r*32+i*4;c=chord(c);ev+=[(o,3.5,b,58,1),(o+2,1.6,b,44,1)]
            for k,x in enumerate((.5,1,1.5,2.5,3,3.5)): ev+=[(o+x,1.2,c[k%3],42+(k%2)*6,1)]
            ev+=[(o,4,n,24,2) for n in c]
        for n,b,l in M: ev+=[(r*32+b,l,n,56,0 if r==0 else 3)]
    T['m-cozy']=render('m-cozy',84,64,{0:(0,92,70,60),1:(24,96,50,45),2:(48,44,64,80),3:(73,62,72,70)},ev)
    # 3. The gallery: a small swing band.
    ev=[];H=[('D2 F2 A2 C3','F3 C4 E4 A4'),('G2 B2 D3 F2','F3 B3 E4 A4'),('C3 B2 G2 E2','E3 B3 D4 G4'),('A2 C#3 E3 G2','G3 C#4 F4 Bb4'),('D2 A2 C3 F2','F3 C4 E4 G4'),('G2 F2 E2 Db2','F3 B3 D4 Ab4'),('C3 G2 E2 G2','E3 A3 D4 G4'),('E2 G2 A2 C#3','G3 C#4 E4 B4')]
    M=[('A4',0,1.5),('C5',1.66,.6),('E5',2.66,1.2),('D5',4,.66),('B4',4.66,1.2),('A4',6.66,1),('G4',8,2.5),('E4',10.66,.4),('G4',11,.66),('A#4',11.66,.4),('A4',12,3),('F5',16.66,1.2),('E5',18,.66),('C5',18.66,1.2),('B4',20,.66),('Ab4',20.66,1.2),('F4',22.66,1),('E4',24,2),('G4',26.66,.4),('B4',27,.66),('D5',27.66,.4),('C#5',28,3)]
    for r in range(2):
        for i,(w,c) in enumerate(H):
            o=r*32+i*4
            for k,n in enumerate(chord(w)): ev+=[(o+k,.9,n,74,1)]
            for x in ((.0,1.66) if i%2 else (.66,2.66)): ev+=[(o+x,.7,n,44,0) for n in chord(c)]
            for x in(0,1,1.66,2,3,3.66): ev+=[(o+x,.3,51,38 if x in(1,3) else 28,9)]
            for x in(1,3): ev+=[(o+x,.2,44,30,9),(o+x,.2,40 if 0 else 38,15,9)]
        for n,b,l in M: ev+=[(r*32+b,l,n,64,2 if r==0 else 3)]
    T['m-jazz']=render('m-jazz',116,64,{0:(0,78,45,45),1:(32,104,64,25),2:(66,78,78,60),3:(11,80,80,70),9:(0,74,70,45)},ev)
    # 4. Papers of grandfather: strings that hold their breath, a celesta, a low piano.
    ev=[]
    for r in range(2):
        for i,(b,c) in enumerate([('C2','C3 Eb3 G3 D4'),('C2','C3 Eb3 Ab3 D4'),('B1','B2 D3 F3 Ab3'),('C2','C3 Eb3 G3 Bb3'),('Ab1','Ab2 C3 Eb3 G3'),('F1','F2 Ab2 C3 G3'),('D2','D3 F3 Ab3 C4'),('G1','G2 B2 F3 Ab3')]):
            o=r*32+i*4;ev+=[(o,3.8,b,50,0),(o,4,b,48,1)]+[(o,4,n,40,1) for n in chord(c)]+[(o+k*.25,.24,chord(c)[3 if k%4 else 2],20+(k%8==0)*10,2) for k in range(16)]
            q=chord(c); ev+=[(o+1,1,nt(q[3])+24,40,3),(o+1.5,1,nt(q[2])+24,34,3),(o+2.5,1.4,nt(q[1])+36 if i%2 else nt(q[0])+36,38,3)]
            if i in(3,7): ev+=[(o+2,1,b,40,4),(o+3,1,b,30,4)]
    T['m-mystery']=render('m-mystery',72,64,{0:(0,96,60,80),1:(48,74,64,90),2:(44,48,80,85),3:(8,72,84,100),4:(47,80,50,90)},ev)
    # 5. The night: cello, harp, warm piano.
    ev=[];H=[('Db2','Ab3 Db4 F4 C5'),('Bb1','Ab3 Db4 F4 Bb4'),('Gb1','Bb3 Db4 F4 Ab4'),('Ab1','Ab3 C4 Eb4 Bb4'),('F2','Ab3 C4 Eb4 Ab4'),('Bb1','Bb3 Db4 F4 C5'),('Eb2','Gb3 Bb3 Db4 F4'),('Ab1','Gb3 C4 Eb4 F4')]
    M=[('F3',0,2),('Ab3',2,1),('C4',3,1),('Bb3',4,3),('Ab3',7,1),('Db4',8,2.5),('C4',10.5,.5),('Bb3',11,1),('C4',12,4),('Eb4',16,2),('Db4',18,1),('C4',19,1),('Db4',20,2),('F4',22,2),('Gb4',24,2),('F4',26,1),('Db4',27,1),('C4',28,2.5),('Eb4',30.5,1.5)]
    for r in range(2):
        for i,(b,c) in enumerate(H):
            o=r*32+i*4;c=chord(c);ev+=[(o,4,b,46,0),(o,4,nt(b)+12,34,0)]
            pat=c+c[::-1]
            for k,n in enumerate(pat): ev+=[(o+k*.5,1.8,n,36+(k==3)*8,2 if r else 0)]
            ev+=[(o,4,n,26,3) for n in c[:3]]
        for n,b,l in M: ev+=[(r*32+b,l*1.02,n,70 if r else 62,1)]+([(r*32+b,l,nt(n)+12,34,4)] if r else [])
    T['m-night']=render('m-night',58,64,{0:(0,86,60,80),1:(42,102,58,85),2:(46,84,80,85),3:(49,56,64,95),4:(40,48,74,95)},ev)
    # 6. Somebody knows: an ostinato and a pulse.
    ev=[]
    for r in range(2):
        for i,(b,n4) in enumerate([('E1','E3 G3 B3 F#4'),('E1','E3 G3 C4 F#4'),('C2','E3 G3 C4 B3'),('A1','E3 A3 C4 B3'),('F1','F3 A3 C4 E4'),('F1','F3 A3 B3 E4'),('B1','F#3 A3 B3 D#4'),('B1','F#3 A3 C4 D#4')]):
            o=r*32+i*4;c=chord(n4)
            for k in range(8): ev+=[(o+k*.5,.4,nt(b)+(12 if k%2 else 0),64-(k%2)*16,0),(o+k*.5,.3,c[(k*3)%4],44+(k%4==0)*14,1)]
            ev+=[(o,4,n,34+r*8,2) for n in c]+[(o,.5,b,72,3)]+([(o+3,.5,b,54,3),(o+3.5,.5,b,62,3)] if i%2 else [])
            for k in range(8): ev+=[(o+k*.5,.1,42,18+(k%2)*8,9)]
            ev+=[(o,.2,36,56,9),(o+2.5,.2,36,42,9)]
            if r and i%2==0: ev+=[(o+1,2.6,nt(c[3])+12,46,4)]
    T['m-pulse']=render('m-pulse',104,64,{0:(38,70,64,20),1:(45,86,50,60),2:(48,66,70,85),3:(47,88,60,70),4:(60,60,80,95),9:(0,62,64,30)},ev)
    # 7. Kirill: guitar on a windowsill.
    ev=[];H=[('E2','B3 E4 G4'),('G2','B3 D4 G4'),('D3','A3 D4 F#4'),('A2','C4 E4 A4'),('C3','G3 E4 G4'),('G2','B3 D4 G4'),('A2','C4 E4 G4'),('B2','A3 D#4 F#4')]
    M=[('B4',0,.75),('G4',.75,.75),('E4',1.5,1.5),('D5',4,.75),('B4',4.75,.75),('G4',5.5,2),('F#4',8,.75),('A4',8.75,.75),('D5',9.5,2),('C5',12,1),('B4',13,.5),('A4',13.5,2),('G4',16,.75),('E5',16.75,.75),('D5',17.5,2),('B4',20,1.5),('G4',21.5,2),('A4',24,.75),('B4',24.75,.75),('C5',25.5,2),('B4',28,3.5)]
    for r in range(2):
        for i,(b,c) in enumerate(H):
            o=r*32+i*4;c=chord(c);ev+=[(o,2,b,66,0),(o+2.5,1.2,b,50,0),(o,3.8,b,60,1)]
            for k,x in enumerate((.5,1,1.5,2,3,3.5)): ev+=[(o+x,.9,c[k%3],46+(k in(1,4))*10,0)]
            for x in(1,3): ev+=[(o+x,.2,39 if 0 else 37,28,9)]
            for k in range(8): ev+=[(o+k*.5,.1,70,20+(k%2)*6,9)]
        for n,b,l in M: ev+=[(r*32+b,l,n,62,2 if r==0 else 3)]
    T['m-kirill']=render('m-kirill',96,64,{0:(25,96,56,40),1:(33,88,64,20),2:(26,80,78,55),3:(22,56,80,60),9:(0,60,70,30)},ev)
    # 8. Morning: the phrase of the rain, answered.
    ev=[];H=[('C2','G3 C4 E4 G4'),('A2','A3 C4 E4 G4'),('F2','A3 C4 F4 A4'),('G2','B3 D4 G4 B4'),('E2','G3 B3 E4 G4'),('A2','A3 C4 E4 A4'),('D2','A3 D4 F4 C5'),('G2','B3 D4 F4 B4')]
    M=[('E5',0,3),('D5',3,1),('C5',4,3),('A4',7,1),('C5',8,2),('F5',10,2),('D5',12,4),('G5',16,3),('E5',19,1),('C5',20,2),('E5',22,2),('F5',24,2),('E5',26,1),('D5',27,1),('D5',28,2),('G4',30,2)]
    for r in range(2):
        for i,(b,c) in enumerate(H):
            o=r*32+i*4;c=chord(c);ev+=[(o,4,b,50,0)]+[(o+k*.5,2,n,38,0) for k,n in enumerate(c+c[-2::-1])]+[(o,4,n,34+r*6,1) for n in c[:3]]
        for n,b,l in M: ev+=[(r*32+b,l,n,62,0),(r*32+b,l,n,40+r*10,2)]
    T['m-dawn']=render('m-dawn',72,64,{0:(0,100,60,70),1:(49,64,70,90),2:(40 if 0 else 42,60,50,90)},ev)
    import json;json.dump(T,open('loops.json','w'))
