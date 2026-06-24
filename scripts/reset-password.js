import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { randomBytes, scryptSync } from "node:crypto";

const dataRoot = resolve(process.env.DATA_PATH || new URL("../data", import.meta.url).pathname);
const usersPath = resolve(dataRoot, "users.json");
const username = process.argv.slice(2).join(" ").trim();

if (!username) {
  console.error("用法：node scripts/reset-password.js 用户名");
  process.exit(1);
}

if (!existsSync(usersPath)) {
  console.error(`没有找到账号数据库：${usersPath}`);
  process.exit(1);
}

function readHidden(prompt) {
  if (process.env.RESET_PASSWORD) return Promise.resolve(process.env.RESET_PASSWORD);
  if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== "function") {
    console.error("当前终端不支持隐藏输入。请使用交互终端执行此命令。");
    process.exit(1);
  }

  return new Promise(resolvePassword => {
    let password = "";
    process.stdout.write(prompt);
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.setEncoding("utf8");

    const onData = character => {
      if (character === "\u0003") {
        process.stdout.write("\n已取消。\n");
        process.exit(130);
      }
      if (character === "\r" || character === "\n") {
        process.stdin.off("data", onData);
        process.stdin.setRawMode(false);
        process.stdin.pause();
        process.stdout.write("\n");
        resolvePassword(password);
        return;
      }
      if (character === "\u007f" || character === "\b") {
        if (password.length) {
          password = password.slice(0, -1);
          process.stdout.write("\b \b");
        }
        return;
      }
      if (character >= " ") {
        password += character;
        process.stdout.write("*");
      }
    };
    process.stdin.on("data", onData);
  });
}

let database;
try { database = JSON.parse(readFileSync(usersPath, "utf8").replace(/^\uFEFF/, "")); }
catch (error) {
  console.error(`账号数据库无法读取：${error.message}`);
  process.exit(1);
}

const usernameKey = username.toLocaleLowerCase("zh-CN");
const user = database.users?.find(item => item.usernameKey === usernameKey || item.username.toLocaleLowerCase("zh-CN") === usernameKey);
if (!user) {
  console.error(`没有找到账号：${username}`);
  process.exit(1);
}

const password = await readHidden("输入新密码：");
if (password.length < 8 || password.length > 128) {
  console.error("密码长度需为 8–128 个字符。");
  process.exit(1);
}
if (!process.env.RESET_PASSWORD) {
  const confirmation = await readHidden("再次输入新密码：");
  if (password !== confirmation) {
    console.error("两次输入的密码不一致。");
    process.exit(1);
  }
}

const salt = randomBytes(16);
user.passwordSalt = salt.toString("base64");
user.passwordHash = scryptSync(password, salt, 64).toString("base64");
user.sessionVersion = (user.sessionVersion || 1) + 1;
user.passwordUpdatedAt = new Date().toISOString();

const temporary = `${usersPath}.${process.pid}.tmp`;
writeFileSync(temporary, JSON.stringify(database, null, 2));
renameSync(temporary, usersPath);
console.log(`账号“${user.username}”的密码已重置，云存档保持不变。`);
