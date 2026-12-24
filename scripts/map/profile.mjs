import { text, C } from "./draw.mjs";
import { LINES } from "./projects.mjs";

// Each curve is an offset of the same two quarter circles.
// The seven lines carry the map palette through to the profile.
export function profileBanner() {
  const colours = ["guard", "wire", "engine", "prove", "ship", "toolkit", "context"]
    .map(id => LINES.find(line => line.id === id).hue);
  const tracks = colours.map((colour,i) => {
    const r = 72 + i*21, s = 270-r;
    return '<path d="M' + (803 - r) + ' 410V333 A' + r+' '+r+' 0 0 1 803 '+(333-r)+' H'+898+' A'+s+' '+s+' 0 0 0 '+(898+s)+' 63V-32" stroke="'+colour+'" stroke-width="16" fill="none"/>';
  }).join('');
  const station = (x,y) => '<circle cx="'+x+'" cy="'+y+'" r="14" stroke="'+C.bg+'" stroke-width="5" fill="'+C.ink+'"/><circle cx="'+x+'" cy="'+y+'" r="6" fill="'+C.bg+'"/>';
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 374" width="1200" height="374" role="img" aria-labelledby="name description">',
    '<title id="name">Luca · Web developer</title><desc id="description">Seven coloured tracks connect the profile to the project map.</desc>',
    '<defs><pattern id="grid" width="24" height="24" patternUnits="userSpaceOnUse"><circle cx="12" cy="12" r="1.4" fill="#25303e"/></pattern></defs>',
    '<rect width="1200" height="374" fill="'+C.bg+'"/><rect x="485" width="715" height="374" fill="url(#grid)"/>',
    text("Luca",50,227,195,{weight:"black",track:-9}).svg,
    text("Web developer",61,296,37,{weight:"regular"}).svg,
    tracks, station(745.4,289.8),station(839,198),station(898,135),station(1054,40),
    '</svg>\n'
  ].join('\n');
}
