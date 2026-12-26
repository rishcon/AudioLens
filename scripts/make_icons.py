import zlib,struct,sys
def png(n,p):
    r=b""
    H=[.28,.52,.8,.45,.62,.3]
    for y in range(n):
        r+=b"\0"
        for x in range(n):
            u,v=(x+.5)/n,(y+.5)/n; q=.22
            dx=max(q-u,u-1+q,0); dy=max(q-v,v-1+q,0); inside=dx*dx+dy*dy<=q*q
            k=int((u-.17)/.11); bar=.17<=u<.83 and 0<=k<6 and ((u-.17)/.11-k)<.62 and abs(v-.5)<H[k]/2*.8
            r+=bytes((255,255,255,255) if bar and inside else (0,122,255,255) if inside else (0,0,0,0))
    c=lambda t,d:struct.pack(">I",len(d))+t+d+struct.pack(">I",zlib.crc32(t+d))
    open(p,"wb").write(b"\x89PNG\r\n\x1a\n"+c(b"IHDR",struct.pack(">IIBBBBB",n,n,8,6,0,0,0))+c(b"IDAT",zlib.compress(r,9))+c(b"IEND",b""))
for n in(16,48,128): png(n,f"public/icons/{n}.png")
