// What robots say in meetings. Kid-friendly words only.
import { fmt } from './util.js';

const LINES = {
  found:      ['I found {v} turned to stone in {room}!', '{v} is a stone statue in {room}! Who did it?', 'Help! {v} got turned to stone in {room}!'],
  bell:       ['I rang the bell! {t} is acting sneaky.', 'I rang the bell because of {t}!'],
  bellNone:   ["I rang the bell! Let's talk.", 'Meeting time! Did anyone see anything?'],
  saw:        ['I SAW {t} zap {v} with the Petrify Ray!', 'It was {t}! I saw {t} turn {v} to stone in {room}!'],
  sawAny:     ['I saw {t} turn someone to stone!', 'It was {t}! I saw it!'],
  tube:       ['I saw {t} use a secret teleporter in {room}!', '{t} beamed away in a secret teleporter!'],
  scanGlitch: ["I'm the Detective. I scanned {t}... {t} is the GLITCH!"],
  scanGood:   ["I'm the Detective. I scanned {t}. {t} is good!"],
  near:       ['I saw {t} near {room}.', '{t} was in {room} a little while ago.'],
  where:      ['I was in {room} doing tasks.', 'I was busy in {room}.', 'I was in {room}.'],
  vouch:      ['{t} was with me. {t} is safe!', '{t} is safe, we were together.'],
  accuse:     ['I think {t} is the Glitch!', '{t} is acting sneaky...', 'Hmm... {t} seems suspicious.'],
  deny:       ["It wasn't me!", "Not me! I'm a good robot!", "Hey! I didn't do it!"],
  denyWhere:  ["It wasn't me! I was in {room}!", 'Not me! I was in {room} the whole time!'],
  skip:       ["I didn't see anything. Let's skip?", "I don't know who it is...", 'No clues. Skip?'],
  claim:      ["I'm the {role}!"],
  realClaim:  ["No way! I'M the real {role}!"],
  joke:       ['Maybe it was me... hehe!', 'Vote for me! Just kidding... or am I?', 'Beep boop. I love space!'],
  shieldTold: ["I'm the Guardian. I put a shield on {t}."],
  shieldSaw:  ['{t} tried to turn me to stone! My shield saved me!'],
};

export function line(kind, vars, rng) {
  const arr = LINES[kind] || LINES.skip;
  return fmt(arr[rng.int(arr.length)], vars);
}
