import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = fileURLToPath(new URL("..", import.meta.url));
const output = join(projectRoot, "library", "roms", "neon-tiles.nes");
const onlyIfMissing = process.argv.includes("--if-missing");

if (onlyIfMissing && existsSync(output)) {
  console.log("演示 ROM 已存在，跳过生成。 ");
  process.exit(0);
}

const origin = 0x8000;
const code = [];
const labels = new Map();
const fixups = [];
const emit = (...bytes) => code.push(...bytes.map(byte => byte & 0xff));
const label = name => labels.set(name, origin + code.length);
const absolute = (opcode, target) => {
  emit(opcode);
  if (typeof target === "number") emit(target, target >> 8);
  else { fixups.push({ at: code.length, target, relative: false }); emit(0, 0); }
};
const branch = (opcode, target) => { emit(opcode); fixups.push({ at: code.length, target, relative: true }); emit(0); };

label("reset");
emit(0x78, 0xd8);                 // SEI, CLD
emit(0xa2, 0x40); absolute(0x8e, 0x4017);
emit(0xa2, 0xff, 0x9a, 0xe8);     // stack, X = 0
absolute(0x8e, 0x2000); absolute(0x8e, 0x2001); absolute(0x8e, 0x4010);
label("vblank1"); absolute(0x2c, 0x2002); branch(0x10, "vblank1");
label("vblank2"); absolute(0x2c, 0x2002); branch(0x10, "vblank2");

emit(0xa9, 0x3f); absolute(0x8d, 0x2006); emit(0xa9, 0x00); absolute(0x8d, 0x2006);
emit(0xa2, 0x00);
label("paletteLoop"); absolute(0xbd, "palette"); absolute(0x8d, 0x2007); emit(0xe8, 0xe0, 0x20); branch(0xd0, "paletteLoop");

emit(0xa9, 0x20); absolute(0x8d, 0x2006); emit(0xa9, 0x00); absolute(0x8d, 0x2006);
emit(0xa0, 0x00, 0xa2, 0x00);
label("fillPages"); emit(0x8a, 0x29, 0x03, 0x18, 0x69, 0x01); absolute(0x8d, 0x2007); emit(0xe8); branch(0xd0, "fillPages"); emit(0xc8, 0xc0, 0x03); branch(0xd0, "fillPages");
emit(0xa2, 0x00);
label("fillRest"); emit(0x8a, 0x29, 0x03, 0x18, 0x69, 0x01); absolute(0x8d, 0x2007); emit(0xe8, 0xe0, 0xc0); branch(0xd0, "fillRest");

emit(0xa2, 0x40, 0xa9, 0x00);
label("attributes"); absolute(0x8d, 0x2007); emit(0xca); branch(0xd0, "attributes");
emit(0xa9, 0x00); absolute(0x8d, 0x2005); absolute(0x8d, 0x2005); absolute(0x8d, 0x2000);
emit(0xa9, 0x1e); absolute(0x8d, 0x2001);
label("forever"); absolute(0x4c, "forever");
label("nmi"); emit(0x40);
label("irq"); emit(0x40);

label("palette");
emit(
  0x0f, 0x21, 0x2a, 0x30, 0x0f, 0x16, 0x27, 0x38,
  0x0f, 0x19, 0x29, 0x39, 0x0f, 0x12, 0x22, 0x32,
  0x0f, 0x21, 0x2a, 0x30, 0x0f, 0x16, 0x27, 0x38,
  0x0f, 0x19, 0x29, 0x39, 0x0f, 0x12, 0x22, 0x32
);

for (const fixup of fixups) {
  const address = labels.get(fixup.target);
  if (address === undefined) throw new Error(`未知标签：${fixup.target}`);
  if (fixup.relative) {
    const nextInstruction = origin + fixup.at + 1;
    const distance = address - nextInstruction;
    if (distance < -128 || distance > 127) throw new Error(`分支距离超出范围：${fixup.target}`);
    code[fixup.at] = distance & 0xff;
  } else {
    code[fixup.at] = address & 0xff;
    code[fixup.at + 1] = address >> 8;
  }
}

const header = Buffer.from([0x4e, 0x45, 0x53, 0x1a, 0x01, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);
const prg = Buffer.alloc(16 * 1024, 0xea);
Buffer.from(code).copy(prg);
const setVector = (offset, address) => { prg[offset] = address & 0xff; prg[offset + 1] = address >> 8; };
setVector(0x3ffa, labels.get("nmi"));
setVector(0x3ffc, labels.get("reset"));
setVector(0x3ffe, labels.get("irq"));

const chr = Buffer.alloc(8 * 1024, 0);
const tiles = [
  [0xaa, 0x55, 0xaa, 0x55, 0xaa, 0x55, 0xaa, 0x55],
  [0x18, 0x3c, 0x7e, 0xff, 0xff, 0x7e, 0x3c, 0x18],
  [0x81, 0x42, 0x24, 0x18, 0x18, 0x24, 0x42, 0x81],
  [0xf0, 0xf0, 0x0f, 0x0f, 0xf0, 0xf0, 0x0f, 0x0f]
];
tiles.forEach((pattern, index) => {
  const offset = (index + 1) * 16;
  pattern.forEach((row, rowIndex) => { chr[offset + rowIndex] = row; chr[offset + 8 + rowIndex] = index % 2 ? row >> 1 : 0; });
});

mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, Buffer.concat([header, prg, chr]));
console.log(`已生成自制演示 ROM：${output}`);
