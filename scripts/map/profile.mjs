// Parametric line engraving. Back-to-front opaque fills hide distant contours.
// The banner is self-contained and uses the map's existing outlined type.
import { text } from "./draw.mjs";

export function profileBanner() {
  const base = "#090a0c";
  const code = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1440 418" width="1440" height="418" role="img" aria-labelledby="title">',
    '<title id="title">Luca · Web developer</title>',
    '<defs><linearGradient id="light"><stop stop-color="#5d636a"/><stop offset=".25" stop-color="#cfd2d6"/><stop offset=".56" stop-color="#fafafa"/><stop offset=".84" stop-color="#a7adb4"/><stop offset="1" stop-color="#4c535c"/></linearGradient>',
    '<linearGradient id="falloff"><stop stop-color="'+base+'"/><stop offset=".375" stop-color="'+base+'"/><stop offset=".52" stop-color="'+base+'" stop-opacity=".3"/><stop offset=".61" stop-color="'+base+'" stop-opacity="0"/></linearGradient></defs>',
    '<rect width="1440" height="418" fill="'+base+'"/>'
  ];
  const bell = x => Math.exp(-x*x);
  for (let j=0; j<86; j++) {
    const t=j/85, pts=[];
    for (let x=250; x<=1510; x+=9) {
      const y = 268+225*t
        - (198+110*t)*bell((x-1105-340*t)/(210+104*t))
        - 190*Math.sin(2.7*t)*bell((x-650-315*t)/155)
        + 43*Math.cos(0.012*x-2.8*t+1.6)
        + 29*Math.sin(0.019*x+5*t);
      pts.push(x+','+y.toFixed(1));
    }
    code.push('<path d="M'+pts.join(' ')+' V650 H250Z" fill="'+base+'" stroke="url(#light)" stroke-width="1.55" stroke-linejoin="round"/>');
  }
  code.push('<rect width="1440" height="418" fill="url(#falloff)"/>',
    text("Luca",56,247,214,{weight:"regular",track:-13,fill:"#f4f5f6"}).svg,
    text("Web developer",70,318,39,{weight:"regular",track:-1,fill:"#b6b9be"}).svg,
    '</svg>\n');
  return code.join('\n');
}

// Three line studies. The labels are outlined to render without a web font.
export function experiment(id) {
  const out = ['<svg xmlns="http://www.w3.org/2000/svg" width="420" height="318" viewBox="0 0 420 318" role="img">',
    '<title>'+id+'</title><rect width="420" height="318" rx="16" fill="#0c0d0f"/>'];
  const v = x => +x.toFixed(1);
  const path = (points, opacity, fill="none", stroke=1.7) => {
    out.push('<polyline points="'+points.map(([x,y])=>v(x)+','+v(y)).join(' ')+'" fill="'+fill+'" stroke="#e8ebef" stroke-opacity="'+v(opacity)+'" stroke-width="'+stroke+'" stroke-linejoin="round"/>');
  };
  if (id === "gradlab") {
    for(let i=0;i<24;i++) {
      const f = i/23, line = [];
      for(let j=0;j<=48;j++){
        const a = j/48, x = 60 + 234*a + 65*f;
        const y = 100+52*f + 30*a - 100*Math.exp(-((a-.46)**2+(f-.29)**2)*15)
          + 49*Math.exp(-((a-.72)**2+(f-.74)**2)*16);
        line.push([x,y]);
      }
      path(line,1-f*.6);
    }
  } else if (id === "quill") {
    for(let j=0;j<7;j++){
      const y = 163-14*j;
      path([[210,y-42],[320,y],[210,y+42],[100,y],[210,y-42]],.43+j*.09,"#0c0d0f",2.1);
    }
    for(let i=0;i<6;i++) {
      const x=137+i*14,y=70+i*5.35;
      path([[x,y],[x+34+(i%3)*13,y-13-(i%3)*4.96]],.86, "none",3);
    }
  } else if(id === "minidns") {
    out.push('<g transform="translate(210,115) rotate(-24)" fill="none" stroke="#e8ebef" stroke-width="1.6">');
    for(let i=1;i<=8;i++) out.push('<ellipse rx="'+v(87*Math.sin(i*Math.PI/16))+'" ry="87" opacity=".68"/>');
    for(let i=-5;i<=5;i++) {
      const a=i*Math.PI/12,w=v(87*Math.cos(a)), y=v(87*Math.sin(a));
      out.push('<path d="M-'+w+' '+y+'Q0 '+(y+v(w*.24))+' '+w+' '+y+'" opacity=".76"/>');
    }
    out.push('<ellipse rx="144" ry="28" stroke-width="2.6"/><circle cx="127" cy="13" r="7" fill="#fff"/></g>');
  } else throw new Error("Missing illustration for "+id);
  out.push(text(id,210,276,58,{weight:"regular",track:-2,anchor:"middle",fill:"#f3f4f5"}).svg,"</svg>\n");
  return out.join("\n");
}
