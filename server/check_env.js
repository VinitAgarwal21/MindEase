import fs from "fs";

const env = fs.readFileSync("c:/Users/vinit/Desktop/MindEase/MindEase/server/.env", "utf8");
console.log(JSON.stringify(env));
