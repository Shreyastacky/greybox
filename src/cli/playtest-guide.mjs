import { brief } from '../input.mjs';
import { playtestGuide,printGuide } from '../playtest-guide.mjs';

const pitch=process.argv.slice(2).join(' ') ||
  'Two friends share a tablet. Each takes a turn driving the tram while their teammate remembers the route changes.';
const input=brief({pitch,title:'Playtest guide'});
process.stdout.write(printGuide(playtestGuide(input.pitch,input.context)));
