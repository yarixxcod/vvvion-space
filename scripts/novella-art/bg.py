import cv2,numpy as np
from PIL import Image
S='/tmp/vn/8e447779/spb_romance_pack/assets/backgrounds/';O='/tmp/vn/out/'
r=lambda n:cv2.imread(S+n+'.jpg').astype(np.float32)/255
W,H=864,1536
def fit(a): 
    a=cv2.resize(a,(W,H),interpolation=cv2.INTER_LANCZOS4); b=cv2.GaussianBlur(a,(0,0),1.4); return np.clip(a+(a-b)*.45,0,1)
def crop(a,x,y,w): h=int(w*H/W); return fit(a[y:y+h,x:x+w])
yy,xx=np.mgrid[0:H,0:W]
def grade(a,mul=(1,1,1),add=(0,0,0),g=1.,sat=1.):
    a=np.clip(a,0,1)**g; m=a.mean(-1,keepdims=True); a=m+(a-m)*sat; return np.clip(a*np.array(mul)+np.array(add),0,1)
def glow(a,cx,cy,R,c,k): 
    q=np.exp(-((xx-cx)**2+(yy-cy)**2)/(2*R*R))[...,None]*k; return 1-(1-a)*(1-q*np.array(c))
def bokeh(a,n,seed,c,lo=14,hi=46,top=1.):
    R=np.random.RandomState(seed);l=np.zeros_like(a)
    for _ in range(n):
        q=np.zeros((H,W),np.float32); cv2.circle(q,(R.randint(0,W),int(R.randint(0,H)*top)),R.randint(lo,hi),float(R.uniform(.05,.2)),-1); l+=cv2.GaussianBlur(q,(0,0),2.5)[...,None]*np.array(c)
    return 1-(1-a)*(1-np.clip(l,0,1))
def vig(a,k): q=((xx/W-.5)**2*1.6+(yy/H-.45)**2*1.7); return a*np.clip(1-k*q*2,0,1)[...,None]
B={}
ca,co,pa,ap,be=[r(n) for n in ['spb_canal_evening','spb_courtyard','spb_paradnaya','spb_apartment_twilight','spb_bedroom_night']]
B['canal']=fit(ca); B['courtyard']=vig(grade(fit(co),(1.0,.93,.88),g=1.12),.5); B['staircase']=fit(pa); B['flat']=fit(ap); B['bedroom']=fit(be)
B['dawn']=glow(grade(fit(ca),(.86,.98,1.18),(.02,.03,.06),.82,.8),430,520,420,(.55,.72,1.),.35)
B['gala']=vig(bokeh(glow(grade(crop(ap[:,::-1],0,0,640),(.62,.9,1.2),(0,.01,.02),1.05,1.05),430,330,380,(.35,.65,1.),.35),34,4,(.35,.66,1.),12,40,.7),.55)
B['balcony']=vig(bokeh(grade(crop(be,352,236,270),(1.08,.92,.86),(.01,0,0),1.05,1.08),16,9,(.45,.72,1.),10,26,1.),.35)
B['shop']=vig(glow(grade(cv2.GaussianBlur(crop(ap,0,560,330),(0,0),.8),(.6,.92,1.22),(0,.01,.02),.86,1.05),520,560,360,(.3,.62,1.),.4),.45)
v=grade(crop(pa[:,::-1],0,260,560),(.72,.72,.7),(0,0,0),1.9,.6); B['vault']=vig(glow(v,430,640,300,(.30,.62,1.),.5),1.15)
B['morning']=glow(grade(fit(be),(1.02,1.04,1.16),(.06,.06,.09),.72,.75),640,560,520,(.7,.85,1.),.45)
B['roof']=vig(bokeh(grade(fit(ca[:760, 40:468]),(1.12,.86,.74),(.02,0,.01),1.25,1.05),10,3,(.45,.7,1.),8,18,1.),.4)
for n,a in B.items(): Image.fromarray((np.clip(a,0,1)[...,::-1]*255).astype(np.uint8)).save(O+'bg-'+n+'.webp',quality=80,method=6)
t=[cv2.resize((a*255).astype(np.uint8),(330,587)) for a in B.values()]; cv2.imwrite('bg.png',np.vstack([np.hstack(t[:6]),np.hstack(t[6:])]))
