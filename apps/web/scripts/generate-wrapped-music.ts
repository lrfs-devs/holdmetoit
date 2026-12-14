// Original eight-second phrases. Run from apps/web with tsx.
import { mkdirSync, writeFileSync } from "node:fs";
const dir = "public/yearly-wrapped/v1";
mkdirSync(dir, { recursive: true });
const rate = 22050;
for (const [name, melody] of Object.entries({
   warm: [62, 69, 66, 64, 59, 66, 62, 57],
   bright: [74, 69, 71, 78, 76, 71, 69, 73],
})) {
   const pcm = new Float32Array(rate * 8);
   function note(midi: number, start: number, length: number, level: number) {
      const frequency = 440 * 2 ** ((midi - 69) / 12);
      for (let i = 0; i < length * rate; i++) {
         const t = i / rate,
            phase = 2 * Math.PI * frequency * t;
         const envelope = Math.sin((Math.PI * t) / length) ** 2;
         pcm[(start * rate + i) % pcm.length] +=
            level * envelope * (Math.sin(phase) + 0.12 * Math.sin(phase * 2));
      }
   }
   // Dmaj7, Aadd9, Bm7, Gmaj9. Wrap release tails across the loop boundary.
   [
      [50, 57, 61],
      [45, 52, 59],
      [47, 54, 57],
      [43, 50, 57],
   ].forEach((chord, i) => chord.forEach((n) => note(n, 2 * i, 3, 0.145)));
   melody.forEach((n, i) => note(n, i, name === "warm" ? 1.6 : 0.95, 0.24));
   const data = Buffer.alloc(44 + pcm.length * 2);
   data.write("RIFF");
   data.writeUInt32LE(data.length - 8, 4);
   data.write("WAVEfmt ", 8);
   data.writeUInt32LE(16, 16);
   data.writeUInt16LE(1, 20);
   data.writeUInt16LE(1, 22);
   data.writeUInt32LE(rate, 24);
   data.writeUInt32LE(rate * 2, 28);
   data.writeUInt16LE(2, 32);
   data.writeUInt16LE(16, 34);
   data.write("data", 36);
   data.writeUInt32LE(data.length - 44, 40);
   pcm.forEach((value, i) =>
      data.writeInt16LE(Math.round(value * 32767), 44 + i * 2)
   );
   writeFileSync(dir + "/" + name + ".wav", data);
}
