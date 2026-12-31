import cv2,numpy as np,json
S='/tmp/vn/8e447779/spb_romance_pack/assets/characters/'
# eyes: cx,cy,half width,up,low,tilt ; mouth: left,right,mid y ; face ellipse
P={
'alisa':dict(e=[(411,380,31,14,10,.02),(531,391,26,13,10,.12)],m=(420,505,514,508,511),f=(463,432,122,158),brow=[(408,340),(538,350)]),
'dmitry':dict(e=[(420,388,31,11,9,.06),(549,400,27,11,9,.12)],m=(414,533,527,543,541),f=(477,455,140,172),brow=[(410,352),(548,366)]),
'bare':dict(e=[(440,275,20,7,6,.08),(531,287,18,7,6,.14)],m=(444,375,517,383,381),f=(482,315,86,110),brow=[(436,252),(530,262)]),
'elena':dict(e=[(307,357,29,14,9,-.12),(423,342,29,14,10,-.14)],m=(323,470,425,457,466),f=(365,400,128,150),brow=[(300,322),(420,306)]),
'kirill':dict(e=[(289,367,27,10,8,-.1),(400,343,28,11,9,-.16)],m=(320,490,422,466,487),f=(362,412,132,162),brow=[(285,344),(395,312)]),
'viktor':dict(e=[(297,358,28,10,9,-.02),(420,350,29,11,9,-.05)],m=(322,500,418,496,500),f=(360,420,135,165),brow=[(292,330),(418,318)]),
'anna':dict(e=[(415,353,27,11,9,.04),(535,363,24,10,9,.1)],m=(414,478,518,483,487),f=(465,415,122,150),brow=[(415,314),(535,325)]),
'sasha':dict(e=[(345,406,29,16,13,-.02),(478,401,29,16,13,-.03)],m=(365,515,478,510,528),f=(415,445,130,140),brow=[(340,362),(480,358)]),
}
def grid(h,w): y,x=np.mgrid[0:h,0:w].astype(np.float32);return x,y
def warp(im,dx,dy):
    x,y=grid(*im.shape[:2]);return cv2.remap(im,x+dx.astype(np.float32),y+dy.astype(np.float32),cv2.INTER_CUBIC,borderMode=cv2.BORDER_REPLICATE)
def G(x,y,cx,cy,sx,sy): return np.exp(-(((x-cx)/sx)**2+((y-cy)/sy)**2)/2)
def shut(im,eyes,k):
    """Pull the upper lid down by k of the opening; the lash line goes with it."""
    h,w=im.shape[:2];x,y=grid(h,w);dy=np.zeros((h,w),np.float32)
    for cx,cy,a,u,l,t in eyes:
        q=np.clip(1-((x-cx)/a)**2,0,1); mid=cy+t*(x-cx); T=mid-u*q; B=mid+l*q; L=2.5
        to=T+L+(B-T-L)*k*1.0; top=T-u*1.1
        inside=(y>top)&(y<to)&(abs(x-cx)<a)
        src=top+(y-top)*((T+L-top)/np.maximum(to-top,1)); d=np.where(inside,src-y,0)
        dy+=d*np.clip(q*4,0,1)
    out=warp(im,dy*0,dy)
    return out
def blink(im,p):
    h,w=im.shape[:2];x,y=grid(h,w);k=p['e'][0][2]/30;out=im.astype(np.float32)
    for cx,cy,a,u,l,t in p['e']:
        a2=a*1.1; q=np.clip(1-((x-cx)/a2)**2,0,1); mid=cy+t*(x-cx); T=mid-(u+4*k)*q; B=mid+(l+1.5*k)*q
        src=np.where(y<B,B+(B-y)*.55+3*k,y); skin=cv2.remap(im,x,src.astype(np.float32),cv2.INTER_CUBIC,borderMode=cv2.BORDER_REPLICATE).astype(np.float32)
        skin=cv2.GaussianBlur(skin,(0,0),1.6*k); f=np.clip((B-y)/np.maximum(B-T,1),0,1)[...,None]
        skin=skin*(1.0-.16*f**2)*np.array([.97,.97,1.0])
        m=np.clip((y-T)/(3*k),0,1)*np.clip((B-y)/(1.2*k)+.5,0,1)*np.clip(q*5,0,1)*(q>0); m=cv2.GaussianBlur(m.astype(np.float32),(0,0),.9*k)[...,None]
        out=out*(1-m)+skin*m
        th=(1.0+1.5*q)*k; lash=np.clip(1.1-abs(y-(B-.6*k))/np.maximum(th,.4),0,1)*np.clip(q*7,0,1)*(q>0); lash=cv2.GaussianBlur(lash.astype(np.float32),(0,0),.55)[...,None]*p.get('lash',.88)
        out=out*(1-lash)+np.array([26,30,44])*lash
        cre=np.clip(1-abs(y-(T+3.5*k))/(1.1*k),0,1)*np.clip(q*3-.4,0,1); cre=cv2.GaussianBlur(cre.astype(np.float32),(0,0),.8)[...,None]*.35; out=out*(1-cre)+out*.62*cre
    return np.clip(out,0,255).astype(np.uint8)
def lips(im,m,o,s=1.):
    if o<=0: return im
    h,w=im.shape[:2];x,y=grid(h,w);x0,y0,x1,y1,ym=m;cx=(x0+x1)/2;hw=(x1-x0)/2
    t=np.clip((x-cx)/hw,-1.6,1.6); line=y0+(y1-y0)*(x-x0)/(x1-x0); line=line+(ym-(y0+y1)/2)*np.clip(1-t**2,0,1)
    p=np.where(abs(t)<.92,np.clip(np.cos(np.clip(t/.92,-1,1)*np.pi/2),0,1)**.8,0); gap=o*p; upl=gap*.22
    spread=np.exp(-np.clip(abs(t)-.55,0,9)**2/.35)
    down=o*spread*.85
    dy=np.zeros((h,w),np.float32); below=y>=line+gap*.78
    fall=np.clip(1-(y-line-gap)/(hw*2.0),0,1); fall=fall*fall*(3-2*fall)
    dy=np.where(below,-np.where(abs(t)<.92,gap*.78,0)*fall-0,0)
    above=(y<line-upl)&(y>line-hw*.7); dy=np.where(above,upl*np.clip(1-(line-y)/(hw*.7),0,1),dy)
    out=warp(im,dy*0,dy).astype(np.float32)
    hole=np.clip((y-(line-upl))/1.6+.5,0,1)*np.clip(((line+gap*.78)-y)/1.6+.5,0,1)*(gap>1.2)
    depth=(y-(line-upl))/np.maximum(gap,1)
    col=np.stack([38+0*x,26+0*x,62+0*x],-1); teeth=np.clip((.42-depth)*6,0,1)*np.clip((.78-abs(t))*5,0,1)*min(1,o/9)
    col=col*(1-teeth[...,None]*.86)+np.array([196,206,216])*teeth[...,None]*.86*(1-.25*abs(t))[...,None]
    hole=cv2.GaussianBlur(hole.astype(np.float32),(0,0),.8)[...,None]
    return np.clip(out*(1-hole)+col*hole,0,255).astype(np.uint8)
def move(im,p,brow=0,inner=0,corner=0,cornerL=None,squint=0):
    """brow: up(+), inner: inner ends up(+), corner: mouth ends up(+)."""
    h,w=im.shape[:2];x,y=grid(h,w);dx=np.zeros((h,w),np.float32);dy=dx.copy();k=p['e'][0][2]/30
    eL,eR=p['e'];
    for (bx,by),side in zip(p['brow'],(1,-1)):
        dy+=brow*k*G(x,y,bx,by,34*k,13*k); ix=bx+side*26*k
        dy+=inner*k*G(x,y,ix,by+3*k,15*k,14*k)
        if inner<0: dx+=-side*inner*.35*k*0
    x0,y0,x1,y1,ym=p['m']; cl=corner if cornerL is None else cornerL
    for cx,cy,c in ((x0,y0,cl),(x1,y1,corner)):
        dy+=c*k*G(x,y,cx,cy,17*k,13*k); dy+=c*.35*k*G(x,y,cx,cy-24*k,22*k,18*k)
        dx+=(1 if cx==x0 else -1)*c*.45*k*G(x,y,cx,cy,17*k,13*k)
    out=warp(im,dx,dy)
    return shut(out,p['e'],squint) if squint else out
def blush(im,p,q):
    h,w=im.shape[:2];x,y=grid(h,w);k=p['e'][0][2]/30;m=np.zeros((h,w),np.float32)
    for (cx,cy,*_),s in zip(p['e'],(-1,1)): m+=G(x,y,cx+s*8*k,cy+48*k,30*k,20*k)
    m=(m*q)[...,None]; return np.clip(im*(1-m)+(im*np.array([.86,.80,1.04])+np.array([0,0,8]))*m,0,255).astype(np.uint8)
def eyes(im,p,col):
    if col=='green': return im
    lab=cv2.cvtColor(im,cv2.COLOR_BGR2LAB).astype(np.float32);h,w=im.shape[:2];x,y=grid(h,w);m=np.zeros((h,w),np.float32)
    for (cx,cy,a,u,l,t),ix in zip(p['e'],p['iris']): m=np.maximum(m,np.clip((13.5-np.hypot(x-ix[0],y-ix[1]))/2,0,1)*np.clip((y-(cy+t*(x-cx)-u*np.clip(1-((x-cx)/a)**2,0,1)))/2,0,1))
    sat=np.clip((np.hypot(lab[...,1]-128,lab[...,2]-128)-6)/10,0,1); m=m*np.where(lab[...,0]>185,0,1)*np.maximum(sat,.25)
    da,db,sl={'blue':(-3,-24,1.0),'brown':(12,16,.74)}[col]; tgt=lab.copy(); tgt[...,0]*=sl; tgt[...,1]=128+da; tgt[...,2]=128+db
    m=cv2.GaussianBlur(m,(0,0),.7)[...,None]; return cv2.cvtColor(np.clip(lab*(1-m)+tgt*m,0,255).astype(np.uint8),cv2.COLOR_LAB2BGR)
P['alisa']['iris']=[(412,381),(531,393)]
