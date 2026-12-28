// Original poster lettering  drawn at display resolution. The two
// supplied JPEGs remain intact in the masthead and band bio.
(() => {
  let seed = 98;
  function random() {
    seed = (Math.imul(1664525,seed)+1013904223)>>>0;
    return seed/4294967296;
  }
  const {floor} = Math;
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
  const glyphs = {
    B:[77,'M1 2Q4 0 13 0H45Q72 0 72 23Q72 38 57 46Q76 50 76 70Q76 99 42 100H3Q-1 100 1 96L5 91Q8 88 8 78V19Q8 11 3 8Q-1 5 1 2ZM35 11V42Q47 42 47 25Q47 10 35 11ZM35 53V84Q35 93 43 87Q50 83 49 69Q48 52 35 53Z'],
    A:[79,'M-2 98Q-2 95 2 92L7 84L29 12L28 5Q26 0 33 0H52Q57 0 58 6L75 87L80 94Q84 100 77 100H45Q39 100 42 94L46 88L44 74H25Q21 87 25 91L29 96Q31 100 25 100H1ZM29 62H42L37 30Z'],
    D:[78,'M2 0H35Q76 -2 76 48Q77 100 36 100H3Q-3 100 1 94Q8 89 8 78V19Q8 11 2 7Q-2 4 2 0ZM35 12V85Q35 92 42 87Q51 79 49 42Q48 11 35 12Z'],
    R:[80,'M4 0H43Q73 -1 73 26Q73 44 55 50Q68 54 71 76Q74 91 79 93Q86 99 70 101Q51 104 47 82L43 64Q42 56 35 56V84Q35 89 40 94Q44 100 38 100H2Q-3 100 1 94Q8 89 8 79V19Q8 11 3 8Q-3 1 4 0ZM35 11V44Q48 46 47 25Q47 10 35 11Z'],
    E:[67,'M3 0H53L60 -1Q64 -1 64 4L66 24Q66 33 59 26Q45 8 35 13V42Q44 42 48 34Q54 28 54 37V60Q54 69 48 62Q41 53 35 54V84Q35 91 45 86Q54 81 61 70Q68 62 67 73L64 96Q64 100 59 100H3Q-3 100 2 94L6 89Q8 86 8 76V20Q8 12 2 7Q-2 0 3 0Z'],
    L:[66,'M3 0H41Q47 0 43 6Q35 11 35 21V84Q35 91 43 87Q55 78 60 65Q65 57 66 66L64 95Q64 100 59 100H3Q-3 100 2 94Q8 89 8 78V19Q8 12 2 7Q-3 0 3 0Z'],
    S:[68,'M60 2Q64 -3 65 4V28Q65 35 59 29Q44 8 34 11Q25 13 28 23Q30 29 44 36Q69 49 67 71Q66 103 31 102Q19 102 10 97L5 99Q0 100 1 90L2 68Q2 61 8 67Q25 96 38 88Q47 78 28 68Q-2 53 2 27Q5 -2 36 -2Q48 -2 57 3Z'],
    O:[80,'M40 -2Q79 -2 79 50Q79 102 40 102Q1 102 1 50Q1 -2 40 -2ZM38 10Q26 10 29 54Q32 91 42 90Q54 90 51 44Q49 10 38 10Z'],
    U:[80,'M3 0H40Q45 0 41 6Q35 13 35 19V70Q35 87 46 87Q58 87 58 68V20Q58 12 52 7Q46 0 54 0H77Q83 0 79 6Q72 12 72 19V67Q72 102 40 102Q8 102 8 73V18Q8 11 2 6Q-2 0 3 0Z']
  };
  function title(){
    const canvas = $('#lettering'), c = canvas.getContext('2d');
    const s = canvas.width/666;
    c.scale(s,s);
    function text(str,y,w,h) {
      const total = [...str].reduce((len,l)=>len+(l===' '?15:glyphs[l][0]+3),-3);
      c.save();
      c.translate(333-w/2,y);
      c.scale(w/total,h/100);
      for (const char of str) {
        if(char===' '){c.translate(15,0);continue}
        const [advance,d] = glyphs[char];
        c.save();
        c.transform(1,0,-.14,1,7,0);
        c.fill(new Path2D(d),'evenodd');
        c.restore();
        c.translate(advance+3,0);
      }
      c.restore();
    }
    function lines(){
      text('BAD REBEL',20,631,110);
      text('SOULS',143,446,132);
    }
    c.save();
    c.transform(1,-.022,-.02,1,3,7);
    for(let i=8;i>=0;i-=2){
      c.save();c.translate(-i*.36,i);
      c.fillStyle = i===0?'#ffe5bf':i===2?'#3a0b05':'#88110d';
      lines();c.restore();
    }
    for(let side of [-1,1]) {
      c.save();
      c.translate(side===1?0:666,0);c.scale(side,1);
      c.fillStyle='#dc201d';
      c.fill(new Path2D('M4 173L105 183 99 200 16 189ZM24 201L96 207 90 222 36 215ZM44 226L89 229 84 243 55 238Z'));
      c.restore();
    }
    c.restore();
    const img=c.getImageData(0,0,canvas.width,canvas.height), d=img.data;
    for(let i=0;i<d.length;i+=4){
      if(!d[i+3]) continue;
      const x=i/4%canvas.width, y=floor(i/4/canvas.width);
      const grain=random();
      const wear=rough(x/16,y/20)+.26*noise(x/2,y/2)+grain*.36;
      const tint=1-.125*grain+.16*noise(x/64,y/64);
      const k=wear>.842? .1 : wear>.74? tint*.57 : tint;
      d[i]*=k;d[i+1]*=k;d[i+2]*=k;
    }
    c.putImageData(img,0,0);
    canvas.hidden=false;$('#title span').hidden=true;
  }
  title();

})();
