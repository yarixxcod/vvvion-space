import cv2,numpy as np,sys,os
from scipy.ndimage import distance_transform_edt as edt
S='/tmp/vn/8e447779/spb_romance_pack/assets/characters/'
def bgfit(L,m):
    h,w=L.shape[:2];y,x=np.mgrid[0:h,0:w];x=x/w*2-1;y=y/h*2-1
    T=np.stack([x**i*y**j for i in range(5) for j in range(5-i)],-1).astype(np.float32)
    A=T[m][::7];out=np.zeros_like(L)
    for c in range(3): k,*_=np.linalg.lstsq(A,L[m][::7][:,c],rcond=None);out[...,c]=T@k
    return out
def cut(name):
    im=cv2.imread(S+name+'.jpg');h,w=im.shape[:2]
    mask=np.full((h,w),cv2.GC_PR_FGD,np.uint8)
    # start: ellipse head + trapeze body as probable
    mask[:]=cv2.GC_BGD if 0 else cv2.GC_PR_BGD
    yy,xx=np.mgrid[0:h,0:w]
    cx=w/2; head=((xx-cx)/(w*.29))**2+((yy-h*.33)/(h*.24))**2<1; body=(yy>h*.45)&(abs(xx-cx)<w*(.12+.62*(yy/h-.42)))
    mask[head|body]=cv2.GC_PR_FGD; mask[:int(h*.05)]=0; mask[:int(h*.4),:int(w*.06)]=0; mask[:int(h*.4),-int(w*.06):]=0
    mask[((xx-cx)/(w*.13))**2+((yy-h*.36)/(h*.13))**2<1]=1; mask[(yy>h*.72)&(abs(xx-cx)<w*.2)]=1
    for (X,Y,R) in {'kirill_default':[(225,470,38),(215,540,30)],'dmitry_shirtless':[(275,290,45),(270,370,45),(620,290,40),(625,370,40),(318,400,24),(318,440,20),(572,385,22),(568,425,18),(336,392,16),(528,432,14),(531,415,12)]}.get(name,[]): cv2.circle(mask,(X,Y),R,0,-1)
    if name=='sasha_default': cv2.fillPoly(mask,[np.array([(300,760),(640,740),(690,900),(735,1040),(720,1120),(560,1180),(250,1180),(110,1080),(170,880)])],1)
    if name=='dmitry_passion_shirt': cv2.fillPoly(mask,[np.array([(600,700),(690,745),(770,840),(800,1000),(815,1247),(560,1247),(540,780)])],1)
    b=np.zeros((1,65));f=np.zeros((1,65)); cv2.grabCut(im,mask,None,b,f,6,cv2.GC_INIT_WITH_MASK)
    fg=((mask==1)|(mask==3)).astype(np.uint8)
    n,lab,st,_=cv2.connectedComponentsWithStats(fg); fg=(lab==1+st[1:,4].argmax()).astype(np.uint8)
    inv=1-fg; n,lab,st,_=cv2.connectedComponentsWithStats(inv)
    for i in range(1,n):
        if st[i,4]<250: fg[lab==i]=1
    I=im.astype(np.float32); far=cv2.dilate(fg,np.ones((61,61)))==0
    B=bgfit(I,far if far.sum()>3000 else fg==0); near=cv2.dilate(fg,np.ones((25,25)))==0
    # local background: known pixels blurred outward over the fit
    k=near.astype(np.float32); R=cv2.GaussianBlur((I-B)*k[...,None],(0,0),25)/(cv2.GaussianBlur(k,(0,0),25)[...,None]+1e-3); B=B+R*np.clip(cv2.GaussianBlur(k,(0,0),25)[...,None]*4,0,1)
    r=cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(9,9)); sure=cv2.erode(fg,r); 
    top=np.arange(h)[:,None]*np.ones((1,w))<h*.62
    band_hair=cv2.dilate(fg,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(33,33))); band=np.where(top,band_hair,cv2.dilate(fg,r))
    sure=np.where(top,cv2.erode(fg,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(17,17))),sure)
    unk=(band==1)&(sure==0)
    d,(iy,ix)=edt(sure==0,return_indices=True); sm=cv2.GaussianBlur(I*sure[...,None],(0,0),5)/(cv2.GaussianBlur(sure.astype(np.float32),(0,0),5)[...,None]+1e-4)
    F=sm[iy,ix]; v=F-B; a=((I-B)*v).sum(-1)/((v*v).sum(-1)+60)
    dist=np.linalg.norm(I-B,axis=-1)
    a=np.maximum(np.clip(a,0,1), 0)
    a=np.clip((a-.12)/.76,0,1)
    inside=np.clip(edt(fg)/5,0,1); a=np.where(fg==1,np.maximum(a,inside),a*np.clip((dist-10)/16,0,1))
    A=np.where(sure==1,1,np.where(unk,a,0)).astype(np.float32); A=cv2.GaussianBlur(A,(0,0),.6); 
    # clean colour of soft pixels
    C=np.where((A>.02)[...,None],(I-B*(1-A[...,None]))/np.maximum(A[...,None],.18),F); C=np.clip(C,0,255); C=np.where((A>.97)[...,None],I,C)
    if name=='dmitry_shirtless':
        lab=cv2.cvtColor(im,cv2.COLOR_BGR2LAB).astype(np.float32); g=(np.hypot(lab[...,1]-128,lab[...,2]-128)<11)&(lab[...,0]>125)&(yy>300)&(yy<480)&((xx<365)|(xx>505)); A=A*(1-cv2.GaussianBlur(cv2.dilate(g.astype(np.float32),np.ones((5,5))),(0,0),1.2))
    out=np.dstack([C,A*255]).astype(np.uint8); cv2.imwrite(name+'.png',out); return out
names=['dmitry_shirtless','dmitry_passion_shirt','kirill_default']
tiles=[]
for n in names:
    o=cut(n).astype(np.float32); bgc=np.array([70,38,30] if len(tiles)%2==0 else [60,110,190],np.float32)
    a=o[...,3:]/255; t=o[...,:3]*a+bgc*(1-a); t=cv2.resize(t,(400,int(400*o.shape[0]/o.shape[1]))); tiles.append(cv2.copyMakeBorder(t,0,600-t.shape[0],0,0,cv2.BORDER_CONSTANT))
while len(tiles)%3: tiles.append(tiles[0]*0)
cv2.imwrite('cut2.png',np.vstack([np.hstack(tiles[i:i+3]) for i in range(0,len(tiles),3)]))
