#!/usr/bin/env python3
"""Step 2 of the "Bennett Cut" font: builds BennettCut.ttf and BennettCut.woff2 from the letters find_letters.py found.

To add a letter Bennett has cut: add its picture to find_letters.py, run it, read the letter's number off v_<picture>.png,
and add it to C below. Up to four cuts of a letter; the font takes the next one each time the letter comes back.
Copy the .woff2 to theme/assets/fonts/bennett-cut.woff2.
Needs fonttools, brotli, numpy, scipy, scikit-image, opencv-python-headless.
"""
import numpy as np,cv2
from scipy import ndimage as nd
from skimage import measure
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.feaLib.builder import addOpenTypeFeaturesFromString
LAB={n:np.load(n+'.npy') for n in ['poetT','poetB','bowl','jan','mtn']}
CAP=700;P=900   # font units; pixels a cap is drawn at
# Letter: every cut worth using, best first: (source, ids, degrees). Weight is evened out below; 'solid' letters have no counter to measure.
C={'A':[('mtn',[8],0),('bowl',[43],4),('poetB',[18],0),('jan',[3],0)],'B':[('bowl',[45],3),('bowl',[42],3),('bowl',[9],11),('poetT',[28],-14)],
'C':[('poetT',[18],13)],'E':[('mtn',[13],0),('poetB',[7],0),('poetT',[11],11),('poetB',[46],-2)],'F':[('bowl',[22],6),('jan',[11],-8),('poetB',[32],6)],
'G':[('poetB',[14],0),('bowl',[3],8),('poetT',[21],-12)],'H':[('poetB',[44],0),('poetB',[5],0),('poetT',[22],-14)],'I':[('mtn',[4],0),('poetB',[13],0),('jan',[9],0),('bowl',[4],12)],
'J':[('jan',[2],0),('poetT',[5],0)],'L':[('poetT',[8],3),('poetB',[17],0),('poetT',[16],-10),('poetB',[25],0)],'M':[('mtn',[10],0),('mtn',[1],0),('poetT',[14],14)],
'N':[('mtn',[6],0),('mtn',[7],0),('jan',[4],0),('poetB',[15],0)],'O':[('mtn',[11],0),('mtn',[2],0),('poetT',[17],0),('poetB',[34],0)],'P':[('poetB',[10],0),('poetT',[15],-8),('poetB',[11],0),('poetB',[39],-3)],
'R':[('mtn',[14],0),('bowl',[21],4),('jan',[6],0),('poetB',[43],-3)],'S':[('poetB',[8],0),('poetB',[27],0),('jan',[10],0),('poetB',[38],-3)],'T':[('mtn',[5],0),('poetB',[3],0),('poetB',[16],0),('poetB',[41],-2)],
'U':[('mtn',[3],0),('jan',[7],0),('poetT',[20],-10),('poetB',[30],8)],'V':[('mtn',[12],0)],'W':[('bowl',[6],7)],'Y':[('jan',[5],0),('bowl',[36],5),('poetB',[28],0),('poetT',[13],-14)]}
nm=lambda l,k:l if not k else f'{l}.{k}'
G={nm(l,k):(*q,None) for l,v in C.items() for k,q in enumerate(v)}
G.update({'ampersand':('poetB',[2],0,0),'exclam':('poetB',[6,19],0,0),'quoteright':('poetB',[20],0,0),'period':('poetB',[19],0,0)})
def even(m,l):
    if l in 'ABDOPR': return 0
    from skimage.morphology import skeletonize
    b=np.pad(m>.5,3); t=b.sum()/max(1,skeletonize(b).sum())/P
    return float(np.clip((.175-t)/2,-.03,.03))
def crop(m):
    y,x=np.where(m>.5); return m[y.min():y.max()+1,x.min():x.max()+1]
def fit(m,h):
    z=h/m.shape[0]; return cv2.resize(m.astype(np.float32),(max(1,round(m.shape[1]*z)),h),interpolation=cv2.INTER_CUBIC if z>1 else cv2.INTER_AREA)
def solid(m):  # close pinholes left by the scan
    b=m>.5; l,k=nd.label(~b); a=nd.sum(~b,l,range(1,k+1)) if k else []
    for i,v in enumerate(a):
        if v<.0025*b.size: b[l==i+1]=1
    l,k=nd.label(b); 
    if k>1:
        s=nd.sum(b,l,range(1,k+1)); 
        for i,v in enumerate(s):
            if v<.02*s.max(): b[l==i+1]=0
    return b.astype(np.float32)
def weigh(m,d):  # move the edge out (d>0) or in by d of the cap height
    q=int(abs(d)*P)+30; b=np.pad(m>.5,q); s=nd.distance_transform_edt(b)-nd.distance_transform_edt(~b)
    s=nd.gaussian_filter(s.astype(np.float32),P*.0085); return crop((s>-d*P).astype(np.float32))
def raw(src,ids,turn):
    m=np.isin(LAB[src],ids).astype(np.float32); m=np.pad(crop(m),40)
    if turn:
        h,w=m.shape; q=int(max(h,w)*.4); m=np.pad(m,q); h,w=m.shape
        m=cv2.warpAffine(m,cv2.getRotationMatrix2D((w/2,h/2),-turn,1),(w,h),flags=cv2.INTER_CUBIC)
    return solid(crop(m))
SMALL={'exclam':1.12,'quoteright':.34,'period':.2,'ampersand':1.12}
M={}
for g,(s,i,t,d) in G.items():
    h=round(P*SMALL.get(g,1)); m=fit(raw(s,i,t),h); m=weigh(m,even(m,g[0]) if d is None else d); M[g]=fit(m,h)
# D and K are not in any of his papercuts yet. D is his O and his I; K is his I and his V on its side.
def paste(c,m,x,y): 
    a=c[y:y+m.shape[0],x:x+m.shape[1]]; np.maximum(a,m[:a.shape[0],:a.shape[1]],out=a)
def D(o,i):
    c=np.zeros((P,o.shape[1]+60),np.float32); r=o.copy(); r[:,:o.shape[1]//2]=0; paste(c,r,0,0); paste(c,i,20,0)
    y,x=np.where(c>.5); h=cv2.convexHull(np.stack([x,y],1).astype(np.int32)); k=np.zeros_like(c); cv2.fillPoly(k,[h],1); return fit(weigh(k,0),P)
def K(i,wide,flip):
    v=np.rot90(M['V'],1); v=v[:,::-1] if v[:,:10].sum()>v[:,-10:].sum() else v   # the point of the V to the left
    if flip: v=v[::-1]
    v=cv2.resize(v.astype(np.float32),(int(P*wide),P-10)); c=np.zeros((P,i.shape[1]+v.shape[1]),np.float32); paste(c,i,0,0); paste(c,v,int(i.shape[1]*.62),5); return fit(weigh(crop(c),0),P)
for k in range(4): M[nm('D',k)]=D(M[nm('O',k)],M[nm('I',(k*3)%4)])
for k,(w,f) in enumerate([(.60,0),(.55,1),(.64,0)]): M[nm('K',k)]=K(M[nm('I',k)],w,f)
M['comma']=M['quoteright']
Y0={'quoteright':CAP*.68,'comma':-CAP*.16,'ampersand':-CAP*.06,'exclam':-CAP*.04}
SB={'O':22,'C':24,'G':24,'T':10,'A':8,'V':6,'W':8,'Y':6,'L':26,'J':18}
def outline(g):
    m=np.pad(M[g],4); m=nd.gaussian_filter(m,2.2); u=CAP/P; pen=TTGlyphPen(None); xs=[]; cs=[]
    for c in measure.find_contours(m,.5):
        a=measure.approximate_polygon(c,2.6)[:-1]
        if len(a)<3: continue
        cs.append([((p[1]-4)*u,(M[g].shape[0]-(p[0]-4))*u+Y0.get(g.split('.')[0],0)) for p in a])
    big=max(cs,key=lambda q:abs(area(q)))
    x0=min(x for q in cs for x,_ in q); sb=SB.get(g.split('.')[0],36)+8; w=max(x for q in cs for x,_ in q)-x0
    for q in cs:
        inside=q is not big and measure.points_in_poly([q[0]],big)[0]; A=area(q)
        if (A>0)!=inside: q=q[::-1]           # outer clockwise, holes the other way
        q=[(round(x-x0+sb),round(y)) for x,y in q]; pen.moveTo(q[0]); [pen.lineTo(p) for p in q[1:]]; pen.closePath()
    return pen.glyph(),round(w+2*sb),sb
def area(q): return sum(q[i][0]*q[(i+1)%len(q)][1]-q[(i+1)%len(q)][0]*q[i][1] for i in range(len(q)))/2
names=['.notdef','space']+sorted(M); gl={};mt={}
e=TTGlyphPen(None).glyph(); gl['.notdef']=gl['space']=e; mt['.notdef']=(400,0); mt['space']=(250,0)
for g in M: gl[g],w,sb=outline(g); mt[g]=(w,sb)
cm={32:'space',160:'space',38:'ampersand',33:'exclam',0x2019:'quoteright',39:'quoteright',44:'comma',46:'period'}
for g in M:
    if len(g)==1: cm[ord(g)]=g; cm[ord(g.lower())]=g
fb=FontBuilder(1000,isTTF=True); fb.setupGlyphOrder(names); fb.setupCharacterMap(cm); fb.setupGlyf(gl); fb.setupHorizontalMetrics(mt); fb.setupHorizontalHeader(ascent=800,descent=-200)
fb.setupNameTable({'familyName':'Bennett Cut','styleName':'Regular','uniqueFontIdentifier':'BennettCut-1','fullName':'Bennett Cut','psName':'BennettCut-Regular','version':'Version 1.0','designer':'Bennett Konesni','copyright':'Letters cut by Bennett Konesni'})
fb.setupOS2(sTypoAscender=800,sTypoDescender=-200,usWinAscent=850,usWinDescent=250,sCapHeight=CAP); fb.setupPost()
V4={l:[g for g in (nm(l,k) for k in range(4)) if g in M] for l in 'ABCDEFGHIJKLMNOPRSTUVWY'}
fea='@any=['+' '.join(g for g in names if g!='.notdef')+'];\n'
for k in range(1,4): fea+=f'lookup C{k} {{\n'+''.join(f' sub {v[0]} by {v[k]};\n' for v in V4.values() if len(v)>k)+f'}} C{k};\n'
# Each time a letter comes back within ten letters, it takes the next cut after the one used last.
fea+='feature calt {\n lookup NEXT {\n'
for far in range(10):
    for v in V4.values():
        for k in range(len(v)):
            n=(k+1)%len(v)
            if len(v)>1: fea+=f"  {'sub' if n else 'ignore sub'} {v[k]} {'@any '*far}{v[0]}'"+(f' lookup C{n}' if n else '')+';\n'
fea+=' } NEXT;\n} calt;\nfeature kern {\n'
al=lambda t:' '.join(g for l in t for g in V4[l])
for l,r,v in [('A','TVWY',-70),('TVWY','A',-70),('L','TVWY',-80),('FP','A',-55),('TYWV','O',-30),('ORU','TWY',-25),('L','O',-20)]: fea+=f' pos [{al(l)}] [{al(r)}] {v};\n'
fea+='} kern;\n'
addOpenTypeFeaturesFromString(fb.font,fea); fb.save('BennettCut.ttf')
f=fb.font; f.flavor='woff2'; f.save('BennettCut.woff2')
import os; print(len(M),'letters and marks; woff2',os.path.getsize('BennettCut.woff2'))
