import { checkModels } from "./model-check";

const result = await checkModels();
console.log(`模型自检：${result.ok ? "通过" : "有错误"}（${result.checkedAt}）`);
for (const role of result.roles) {
  console.log(
    `${role.label.padEnd(16)} ${role.model} · ${role.latencyMs}ms · 期望 ${role.expectedVote > 0 ? "+1" : role.expectedVote}` +
      `${role.ok ? " · 通过" : ` · 错误：${role.error}`}`,
  );
  if (role.reason) console.log(`  理由：${role.reason}`);
}
if (!result.ok) process.exitCode = 1;
