import sys;sys.path.insert(0,'/tmp/vn/w')
from face import *
import subprocess,os
from PIL import Image
OUT='/tmp/vn/out/';os.makedirs(OUT,exist_ok=True)
rd=lambda n:cv2.imread(S+n+'.jpg')
def save(a,n,q=84):
    a=np.clip(a,0,255).astype(np.uint8); Image.fromarray(cv2.cvtColor(a,cv2.COLOR_BGRA2RGBA if a.shape[2]==4 else cv2.COLOR_BGR2RGB)).save(OUT+n+'.webp',quality=q,method=6,alpha_quality=90)
# base picture and the change of the face for every emotion
al,sad,pas=rd('alisa_default'),rd('alisa_sad'),rd('alisa_emerald_passion');bl=rd('alisa_blush')
dm,an,sh=rd('dmitry_default'),rd('dmitry_angry'),rd('dmitry_passion_shirt');bare=rd('dmitry_shirtless')
E={
'alisa':{'calm':al,'smile':move(al,P['alisa'],corner=8,brow=2,squint=.12),'blush':bl,'surprise':lips(move(al,P['alisa'],brow=11,corner=-2),P['alisa']['m'],5),'sad':sad,'angry':move(al,P['alisa'],brow=-3,inner=-10,corner=-7),'passion':blush(shut(pas,P['alisa']['e'],.16),P['alisa'],.45)},
'dmitry':{'calm':dm,'smirk':move(dm,P['dmitry'],corner=9,cornerL=1,inner=0,brow=2),'tender':move(dm,P['dmitry'],corner=6,brow=3,inner=4,squint=.12),'angry':an,'sad':move(dm,P['dmitry'],inner=8,corner=-5),'surprise':lips(move(dm,P['dmitry'],brow=8),P['dmitry']['m'],4),'passion':shut(sh,P['dmitry']['e'],.16)},
'bare':{'calm':bare,'tender':move(bare,P['bare'],corner=6,brow=3,inner=4,squint=.12),'passion':shut(lips(bare,P['bare']['m'],2.5),P['bare']['e'],.18)},
}
for n in ['elena','kirill','viktor','anna','sasha']:
    a,p=rd(n+'_default'),P[n]
    E[n]={'calm':a,'smile':move(a,p,corner=6,brow=2,squint=.14),'surprise':move(a,p,brow=9,corner=-1),'sad':move(a,p,inner=8,corner=-6),'angry':move(a,p,brow=-3,inner=-9,corner=-12 if n=='kirill' else -7)}
E['kirill']['serious']=move(a:=rd('kirill_default'),P['kirill'],brow=-3,inner=-2,corner=-11); E['kirill']['passion']=shut(lips(a,P['kirill']['m'],2.5),P['kirill']['e'],.2)
for k in ['angry']: E['sasha'].pop(k); E['anna'].pop(k)
meta={}
def rect(cx,cy,rx,ry): return [int(cx-rx),int(cy-ry),int(2*rx),int(2*ry)]
for n,em in E.items():
    p=P[n];cx,cy,rx,ry=p['f'];k=p['e'][0][2]/30;h,w=al.shape[:2] if n!='bare' else bare.shape[:2];x,y=grid(h,w)
    # inside of the face only: hair and jaw line stay with the body
    base=em['calm']; inner=np.clip((1-((x-cx)/(rx*.97))**2-((y-cy)/(ry*.97))**2)*5,0,1)
    F=rect(cx,cy,rx,ry); ex=[e[0] for e in p['e']];ey=[e[1] for e in p['e']]; ew=int(38*k)
    Ey=[min(ex)-ew,min(ey)-int(22*k),max(ex)-min(ex)+2*ew,max(ey)-min(ey)+int(42*k)]
    m=p['m'];mw=(m[2]-m[0]);Mo=[int(m[0]-mw*.35),int(min(m[1],m[3])-mw*.3),int(mw*1.7),int(mw*1.35)]
    cols=['green','blue','brown'] if n=='alisa' else ['own']
    cw=F[2]*len(cols)+max(Ey[2],Mo[2]*2); ch=max(F[3],Ey[3]+Mo[3]); sheet=np.zeros((ch*len(em),cw,4),np.float32); names=list(em)
    def patch(img,R,mask):
        return np.dstack([img,mask*255]).astype(np.float32)[R[1]:R[1]+R[3],R[0]:R[0]+R[2]]
    def soft(R,f=9):
        return np.clip(np.minimum.reduce([x-R[0],R[0]+R[2]-1-x,y-R[1],R[1]+R[3]-1-y])/(f*k),0,1)
    for i,(e,img) in enumerate(em.items()):
        for j,c in enumerate(cols):
            im=eyes(img,p,c) if c!='own' else img; q=patch(im,F,inner); sheet[i*ch:i*ch+F[3],j*F[2]:(j+1)*F[2]]=q
        X=F[2]*len(cols); q=patch(blink(img,p),Ey,soft(Ey)*inner); sheet[i*ch:i*ch+Ey[3],X:X+Ey[2]]=q
        for j,o in enumerate((5,11)):
            q=patch(lips(img,m,o*k) if n!='sasha' else move(img,p,corner=-3*(j+1)),Mo,soft(Mo)*inner); sheet[i*ch+Ey[3]:i*ch+Ey[3]+Mo[3],X+j*Mo[2]:X+(j+1)*Mo[2]]=q
    save(sheet,'face-'+n,86); meta[n]=dict(size=[w,h],face=F,eyes=Ey,mouth=Mo,row=ch,colors=cols,emotions=names,sheet=[cw,ch*len(em)])
# hair of the heroine
def hairmask(img,A):
    h,w=img.shape[:2];x,y=grid(h,w);g=np.full((h,w),cv2.GC_PR_BGD,np.uint8)
    lab=cv2.cvtColor(img,cv2.COLOR_BGR2LAB).astype(np.float32);hue=cv2.cvtColor(img,cv2.COLOR_BGR2HSV).astype(np.float32)
    brown=(lab[...,0]<150)&(hue[...,0]>=3)&(hue[...,0]<=17)&(hue[...,1]>40)&(hue[...,1]<175)
    zone=(y<900)&(x>120)&(x<720)
    g[zone&brown]=3; f=((x-463)/118)**2+((y-450)/165)**2<1; g[f]=0; g[(y>900)|(A<.02)]=0
    neck=(abs(x-440)<75)&(y>600); g[neck]=0; g[(y>735)&(x<470)]=0; g[(y>700)&(x>676)]=0; g[(y>690)&(lab[...,0]>118)]=0; g[(y>690)&(x>640)&(lab[...,0]>88)]=0
    g[((x-430)/90)**2+((y-190)/45)**2<1]=1; g[((x-275)/28)**2+((y-540)/70)**2<1]=1; g[((x-610)/22)**2+((y-560)/90)**2<1]=1
    b=np.zeros((1,65));ff=np.zeros((1,65));cv2.grabCut(img,g,None,b,ff,5,cv2.GC_INIT_WITH_MASK)
    m=((g==1)|(g==3)).astype(np.uint8); n,l,st,_=cv2.connectedComponentsWithStats(m); m=np.isin(l,[i for i in range(1,n) if st[i,4]>900]).astype(np.float32)
    r,e=9,1e-3*255*255; I=lab[...,0];mm=lambda a:cv2.boxFilter(a,-1,(r*2+1,)*2); a=(mm(I*m)-mm(I)*mm(m))/(mm(I*I)-mm(I)**2+e); q=mm(a)*I+mm(mm(m)-a*mm(I)); return np.clip((np.maximum(q,cv2.GaussianBlur(m,(0,0),1.2))-.1)/.8,0,1)*(1-np.clip((1-((x-463)/112)**2-((y-455)/158)**2)*6,0,1))
def tint(bgr,m,c):
    lab=cv2.cvtColor(np.clip(bgr,0,255).astype(np.uint8),cv2.COLOR_BGR2LAB).astype(np.float32);L,a,b=lab[...,0],lab[...,1]-128,lab[...,2]-128
    if c=='black': t=(L*.55+2,a*.18,b*.05-2)
    if c=='copper': t=(L*1.08+4,a*1.35+17,b*1.35+15)
    if c=='blonde': t=(255*(np.clip(L/255,0,1)**.58)*1.0+6,a*.55+6,b*.72+11)
    out=cv2.cvtColor(np.clip(np.dstack([t[0],t[1]+128,t[2]+128]),0,255).astype(np.uint8),cv2.COLOR_LAB2BGR).astype(np.float32);return bgr*(1-m[...,None])+out*m[...,None]
tiles=[]
for o,f in {'trench':'alisa_default','emerald':'alisa_emerald_passion','velvet':'alisa_black_velvet','lace':'alisa_lingerie_robe'}.items():
    c=cv2.imread('/tmp/vn/w/'+f+'.png',-1).astype(np.float32); m=hairmask(rd(f),c[...,3]/255)
    for col in ['chestnut','black','copper','blonde']:
        v=c.copy()
        if col!='chestnut': v[...,:3]=tint(c[...,:3],m,col)
        save(v,f'alisa-{o}-{col}'); a=v[...,3:]/255; tiles.append(cv2.resize(v[...,:3]*a+np.array([90,60,50])*(1-a),(250,375)))
cv2.imwrite('/tmp/vn/w/hair.png',np.vstack([np.hstack(tiles[:8]),np.hstack(tiles[8:])]))
for n,f in {'dmitry-coat':'dmitry_default','dmitry-shirt':'dmitry_passion_shirt','dmitry-bare':'dmitry_shirtless','elena':'elena_default','kirill':'kirill_default','viktor':'viktor_default','anna':'anna_default','sasha':'sasha_default'}.items(): save(cv2.imread('/tmp/vn/w/'+f+'.png',-1),n)
json.dump(meta,open(OUT+'faces.json','w'),ensure_ascii=False)
# check: every emotion on another body
T=[]
for n,b in {'alisa':'alisa-lace-copper','dmitry':'dmitry-shirt','bare':'dmitry-bare','kirill':'kirill','viktor':'viktor','elena':'elena'}.items():
    q=meta[n];B=np.array(Image.open(OUT+b+'.webp').convert('RGBA')).astype(np.float32);A=np.array(Image.open(OUT+'face-'+n+'.webp').convert('RGBA')).astype(np.float32);row=[]
    def put(C,sx,sy,R):
        s=A[sy:sy+R[3],sx:sx+R[2]];a=s[...,3:]/255;t=C[R[1]:R[1]+R[3],R[0]:R[0]+R[2],:3];t[:]=s[...,:3]*a+t*(1-a)
    for i,e in enumerate(q['emotions'][:7]):
        C=B.copy();put(C,q['face'][2]*(i%len(q['colors'])),i*q['row'],q['face']);X=q['face'][2]*len(q['colors'])
        if i==1: put(C,X,i*q['row'],q['eyes'])
        if i in(2,): put(C,X+q['mouth'][2],i*q['row']+q['eyes'][3],q['mouth'])
        cx,cy,rx,ry=P[n]['f'];a=C[...,3:]/255;C=C[...,:3]*a+np.array([50,60,90])*(1-a);row.append(cv2.resize(C[int(cy-ry*1.7):int(cy+ry*1.6),max(0,int(cx-rx*1.7)):int(cx+rx*1.7)],(280,300)))
    while len(row)<7: row.append(row[0]*0)
    T.append(np.hstack(row))
cv2.imwrite('/tmp/vn/w/check.png',cv2.cvtColor(np.vstack(T).astype(np.uint8),cv2.COLOR_RGB2BGR))
