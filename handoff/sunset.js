// Reuse the original landscape on the main page and the sunset comparison.
(() => {
  const canvas = $('#scenery');
  const combined = canvas.classList.contains('backdrop');
  if (combined && new URLSearchParams(location.search).get('design') === 'video') {
    canvas.remove();
    return;
  }
  let seed = 98;
  function random() {
    seed = (Math.imul(1664525,seed)+1013904223)>>>0;
    return seed/4294967296;
  }
  const {floor,min,max,abs,round} = Math;
  const smooth = v=>v*v*(3-2*v);
  const noiseMap = Float32Array.from({length:512*512}, ()=>random()-.5);
  function noise(x,y){
    const a = floor(x), b = floor(y);
    const row = (b&511)*512, next = ((b+1)&511)*512;
    const i = a&511, j = (a+1)&511;
    const tx = smooth(x-a),ty=smooth(y-b);
    return (noiseMap[row+i]*(1-tx)+noiseMap[row+j]*tx)*(1-ty)
          +(noiseMap[next+i]*(1-tx)+noiseMap[next+j]*tx)*ty;
  }
  function rough(x,y){
    return noise(x,y)+.52*noise(x*2.1,y*2.1)+.27*noise(x*4.4,y*4.4)+.15*noise(x*9.2,y*9.2)+.09*noise(x*18.7,y*18.7);
  }
  const clamp = t => min(1,max(0,t));
  // Original sunset hero. Coordinates describe a 600-unit print centered on the sun.
  function landscape() {
    const width=canvas.clientWidth, height=canvas.clientHeight;
    if (!width || !height) return;
    const mobile=!combined && width<=740;
    const artH=mobile ? min(406,width*.81): height;
    const ratio=min(1.75,1950/width,devicePixelRatio||1);
    const s=artH/600*ratio, W=canvas.width=round(width*ratio), H=canvas.height=round(height*ratio);
    let cx=round(W*(mobile?.52:.743)), lift=0;
    if (combined) {
      // Anchor the sun to the lettering as the video and title columns resize.
      const title=$('#title').getBoundingClientRect();
      const phone=matchMedia('(max-width:740px)').matches;
      const anchor=phone ? .63 : .78;
      if (!phone) lift=round(16*ratio);
      cx=round((title.left-canvas.getBoundingClientRect().left+title.width*anchor)*ratio);
    }
    const c=canvas.getContext('2d',{alpha:false});
    seed=835;
    const left=-cx/s, right=(W-cx)/s;
    const img=c.createImageData(W,H),data=img.data;
    const sun=mobile?248:251, radius=mobile?158:148;
    const dark='#0a0808';
    for(let py=0;py<H;py++){
      const y=(py+lift)/s;
      for (let px=0;px<W;px++) {
        const i=4*(py*W+px),x=(px-cx)/s;
        data[i+3]=255;
        if(y>395||x<-855){data[i]=10;data[i+1]=8;data[i+2]=8;continue}
        const r2=x*x+(sun-y)**2;
        const distance=Math.sqrt(r2);
        const cloud=rough(x/138+4,y/29+.00013*x)+.21*rough(x/42,y/4.7);
        const light=clamp((410-distance)/284 + cloud*.51 + (y-195)*.0017);
        const inSun=distance < radius+.65*cloud;
        let r=31+light*211, g=6+light*light*40, b=10+light*7;
        if(cloud>.36 && y>45) {r+=64;g+=41;}
        if(cloud<-.34) {r*=.44;g*=.65;b*=.73;}
        if(inSun){
          const stripe=(noise(x/115,y*.8)+.12*noise(x/80,y*4));
          const t=clamp((y-86)/235 + cloud*.09);
          r=255;g=189-102*t;b=62-47*t;
          if((stripe<-.375&&y>195) || (cloud<-.5 && y>160)) {r-=14;g-=56;b-=12}
        }
        data[i]=r;data[i+1]=g;data[i+2]=b;
      }
    }
    c.putImageData(img,0,0);
    c.setTransform(s,0,0,s,cx,-lift);
    function path(d,fill,weight=0) {
      if(weight){ c.strokeStyle=fill;c.lineWidth=weight;c.stroke(new Path2D(d)) }
      else {c.fillStyle=fill;c.fill(new Path2D(d))}
    }
    for(let k=0;k<120;k++) {
      const x=random()*900-460, y=random()*220+60, len=random()**2*125;
      const dy=random()*2.6;
      path('M'+x+' '+y+'l'+len+' '+(-dy)+' -'+len*.6+' '+dy*1.4+'Z',random()>.4?'#30000070':'#fc6e1d55');
    }
    function mountains(points,base,red,lit,variation,offset){
      const edge=[];
      let n=0;
      for(let j=0;j<W;j++) {
        const x=(j-cx)/s;
        while(n<points.length-2 && x>points[n+1][0])n++;
        const [x0,y0]=points[n], [x1,y1]=points[n+1];
        edge[j]=y0+(y1-y0)*clamp((x-x0)/(x1-x0))+variation*(rough(x/50,offset)+.19*rough(x/9,offset+1)) + (random()-.5)*2.7;
      }
      c.beginPath();c.moveTo(left,610);
      for(let j=0;j<W;j++) c.lineTo((j-cx)/s,edge[j]);
      c.lineTo(right+1,610);c.closePath();c.fillStyle=base;c.fill();
      c.save();c.clip();
      for(let j=0;j<W;j++){
        const x=(j-cx)/s;
        const slope=(edge[min(W-1,j+12)]-edge[max(0,j-12)])/15;
        const facing=x<0?1:-1;
        const light=slope*facing + noise(x/22,offset)*.64;
        const depth=(light>.09?1:.21)*(8+random()*55);
        if(random()<.29)continue;
        const y=edge[j], dx=facing*(.8+noise(x/50,offset)*.9);
        for(let t=0;t<depth;t+=1+random()*3){
          const u=x+dx*t+noise(x/30,t/40)*t;
          if(random()>.7)continue;
          c.fillStyle=(t<11&&random()<.52 || light>.59 && random()>.75)?lit:red;
          c.fillRect(u,y+t,random()*3.8+.6,random()*2.1);
        }
      }
      c.restore();
    }
    mountains([[-820,288],[-330,218],[-230,253],[-185,241],[-140,277],[-119,269],[-97,279],[-61,267],[-19,292],[18,273],[30,277],[69,244],[95,233],[106,249],[125,243],[153,256],[192,219],[270,240],[800,178]],'#9c1510','#e83512','#ff681d',23,52);
    mountains([[-800,162],[-366,265],[-306,214],[-261,229],[-237,210],[-190,254],[-169,243],[-99,302],[-58,314],[-33,306],[24,325],[67,288],[119,275],[177,216],[190,208],[206,221],[246,192],[294,158],[365,227],[550,235]],'#400a0a','#bc1511','#f53514',34,9);
    mountains([[-830,240],[-530,289],[-377,258],[-325,293],[-259,312],[-226,300],[-142,343],[-112,329],[-49,358],[-26,365],[49,337],[98,333],[154,287],[206,267],[231,278],[270,246],[320,255],[600,212]],'#17090a','#99110c','#ed2413',21,87);
    mountains([[-880,260],[-363,334],[-318,327],[-177,371],[-141,361],[-52,382],[30,372],[146,345],[213,321],[319,291],[419,270],[800,244]],'#0b0808','#59100d','#b8140d',15,138);
    for(let k=0;k<6700;k++) {
      const x=random()*1050-540,y=373+random()**2*219;
      if(y<382-abs(x)/15 || noise(x/83,y/28)+random()*.65<.31)continue;
      c.fillStyle=random()>.91?'#d52810':'#71120d';
      c.fillRect(x,y,random()*19,random()*1.3);
    }
    const road='M-38 374 C-24 379 45 375 30 382 C9 393 -134 390 -99 409 C-81 419 94 425 65 443 C40 459 -181 466 -453 603 L192 605 C93 551 333 460 147 428 C60 413 -108 408 -76 400 C-39 391 70 388 34 380 C26 377 -19 377 -38 374Z';
    // Extend the road from its raised vanishing point to the bottom edge.
    c.save();
    if (lift) {
      c.translate(0,374);
      c.scale(1,1+lift/(s*(600-374)));
      c.translate(0,-374);
    }
    path(road,'#0c0a09');
    path(road,'#db4920',2.2);
    path('M-38 374 C10 380 48 378 26 383 C-11 392 -129 394 -95 408 C-72 419 106 425 77 443 C52 460 -167 474 -411 603','#ffa442',2.2);
    path('M-356 600 C-186 489 63 463 79 445 C57 470 -163 486 -326 600Z','#ad3014');
    path('M-69 402 C-41 411 92 413 144 431 C262 472 26 523 82 600 L123 600 C69 519 285 476 153 431 C106 413 -35 411 -69 402Z','#c23412');
    path('M-49 374 C-9 377 57 377 31 383 C6 389 -105 393 -89 404 C-62 417 120 419 121 443 C122 473 -91 508 -165 610','#ed861f',1.2);
    path('M-145 603 Q-120 560 -50 525 Q-91 552 -108 603Z M-19 511 Q8 501 50 484 L62 484 Q26 499 3 511Z M72 475 Q97 465 110 456 L117 456 Q106 465 83 475Z M118 449 Q124 442 115 437 L120 437 Q129 441 123 449Z M105 433 L76 426 Q100 429 111 433Z M58 424 L19 419 L52 422Z','#ffb43c');
    path('M-203 606 C-130 511 62 476 105 452 C80 469 -128 522 -178 606Z','#e3761d');
    c.restore();
    function pole(x,y,h,lean) {
      c.save();c.translate(x,y);c.scale(h/245,h/245);c.rotate(lean);
      path('M-5 2L-3 -244L3 -245L5 2Z M-33 -230H34V-226H-33Z M-25 -212H26V-209H-25Z',dark);
      path('M-24 -229L0 -211L26 -229M-22 -210L0 -191L22 -210',dark,2);
      for(const xx of [-29,-19,19,29]){c.fillStyle=dark;c.fillRect(xx-2,-235,4,6)}
      c.restore();
    }
    const poles=[[16,377,22],[45,379,31],[69,381,42],[94,384,56],[134,391,84],[189,400,127],[278,422,217],[456,478,411],[806,540,720]];
    for(let k=0;k<poles.length;k++){
      const [x,y,h]=poles[k];
      pole(x,y,h,.027);
      if(k===0)continue;
      const [px,py,ph]=poles[k-1];
      for(let a of [-.093,.098,.139]){
        const x1=px+ph*a,y1=py-.95*ph,x2=x+h*a,y2=y-.95*h;
        path('M'+x1+' '+y1+' Q'+(x1+x2)*.5+' '+((y1+y2)*.5+h*.215)+' '+x2+' '+y2,dark,max(.52,h*.0052));
      }
    }
    for(const [x,y,d] of [[-86,179,1],[-66,164,.64],[-36,187,.5],[95,123,.92],[123,137,.52]]){
      c.save();c.translate(x,y);c.scale(d,d);c.rotate(-.21);
      path('M-12 -4Q-3 -4 0 0Q3 -6 13 -6Q4 -4 0 4Q-4 -1 -12 -4','#220d09');
      c.restore();
    }
    const painted=c.getImageData(0,0,W,H),p=painted.data;
    for(let j=0;j<H;j++) {
      const y=(j+lift)/s;
      const fade=mobile?1-smooth(clamp((y-320)/243)):1;
      for(let i=0;i<W;i++){
        const k=(j*W+i)*4,x=(i-cx)/s;
        const a=combined?1:mobile?fade:smooth(clamp((i/W-.15)/.5))*(.84+.16*smooth(clamp((i/W-.38)/.26)));
        const grain=random(),coarse=noise(x/2.1,y/2.1), speckle=grain+.42*coarse;
        const wear=speckle>1.134?.22:speckle>1.025?.55:1;
        const factor=wear*(.75+grain*.36+.19*coarse+.15*noise(x/35,y/35))*(1-.54*clamp((115-y)/115));
        const texture=grain*6+coarse*8+(speckle<-.133?26:0);
        p[k]=10+a*(p[k]*factor-10)+texture;
        p[k+1]=8+a*(p[k+1]*factor-8)+texture*.77;
        p[k+2]=7+a*(p[k+2]*factor-7)+texture*.62;
      }
    }
    c.putImageData(painted,0,0);
  }
  let timer;
  landscape();
  window.addEventListener('resize',()=>{clearTimeout(timer);timer=setTimeout(landscape,150)});
})();
