import { RULE_CITATIONS, citationsForRule } from "./citations";
import { loadSources } from "./load";

const { docs } = loadSources();

console.log(`规范条文库：${docs.length} 部依据源`);
for (const doc of docs) {
  console.log(
    `- ${doc.id} | ${doc.title} | ${doc.version} | ${doc.effectiveFrom} | ${doc.tier} | ${doc.articles.length} 条 | ${doc.snapshotHash.slice(0, 12)}`,
  );
}

console.log("\n已挂上条文锚的规则：");
for (const ruleId of Object.keys(RULE_CITATIONS)) {
  const citations = citationsForRule(ruleId, { docs, byId: new Map(docs.map((d) => [d.id, d])) });
  console.log(
    `- ${ruleId}: ${citations.map((c) => `${c.sourceId} 第 ${c.articleNo} 条「${c.quote}」`).join("；")}`,
  );
}
