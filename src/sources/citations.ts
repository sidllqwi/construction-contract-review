import {
  SourceCitation,
  assertCitationAgainstSource,
  type SourceCitation as SourceCitationType,
} from "../contracts/review";
import type { LoadedSources } from "./load";

export interface CitationTemplate {
  sourceId: string;
  articleNo: string;
  quote: string;
  /** 为什么这条规则要引这条依据，给报告解释用 */
  note: string;
}

/**
 * 规则 → 条文锚的映射。
 * 只放已核对过原文的对应关系；没有把握的规则宁可空着，不要硬配。
 */
export const RULE_CITATIONS: Record<string, CitationTemplate[]> = {
  "PAY-03": [
    {
      sourceId: "SRC-MOHURD-2017-138",
      articleNo: "7",
      quote: "保证金总预留比例不得高于工程价款结算总额的3%",
      note: "质保金总预留比例上限",
    },
  ],
  "TIME-02": [
    {
      sourceId: "SRC-CIVIL-CODE-585",
      articleNo: "585",
      quote:
        "约定的违约金过分高于造成的损失的，人民法院或者仲裁机构可以根据当事人的请求予以适当减少",
      note: "违约金过分高于损失时可请求酌减",
    },
  ],
  "CLM-01": [
    {
      sourceId: "SRC-GF2017-0201",
      articleNo: "19.1",
      quote: "承包人应在知道或应当知道索赔事件发生后28天内",
      note: "示范文本的索赔意向通知期限基准",
    },
  ],
  "PRICE-01": [
    {
      sourceId: "SRC-GF2017-0201",
      articleNo: "11.1",
      quote: "市场价格波动超过合同当事人约定的范围，合同价格应当调整",
      note: "示范文本的价格调整机制；专用条款可另行约定风险范围，示范文本本身不强制",
    },
  ],
  "PAY-01": [
    {
      sourceId: "SRC-SME-PAY-2025",
      articleNo: "9",
      quote: "不得约定以收到第三方付款作为向中小企业支付款项的条件或者按照第三方付款进度比例支付中小企业款项",
      note: "前提：承包人为中小企业、发包人为大型企业或机关事业单位；大型企业不得以第三方付款为付款条件",
    },
    {
      sourceId: "SRC-SPC-2024-11",
      articleNo: "1",
      quote: "大型企业在建设工程施工、采购货物或者服务过程中，与中小企业约定以收到第三方向其支付的款项为付款前提的",
      note: "背靠背条款在大型企业与中小企业之间可被认定无效",
    },
  ],
  "QTY-01": [
    {
      sourceId: "SRC-GF2017-0201",
      articleNo: "1.13",
      quote: "工程量清单偏差超出专用合同条款约定的工程量偏差范围的",
      note: "示范文本要求偏差超出专用条款约定范围时修正清单并调价；本样本专用条款把超出±10%部分仍按原单价，属于压窄调价区间",
    },
  ],
  "CHG-02": [
    {
      sourceId: "SRC-GF2017-0201",
      articleNo: "10.4.2",
      quote: "发包人逾期未完成审批或未提出异议的，视为认可承包人提交的变更估价申请",
      note: "示范文本的变更估价默示认可机制；本样本只写14日审批，没有约定逾期后果",
    },
  ],
  "MISS-01": [
    {
      sourceId: "SRC-GF2017-0201",
      articleNo: "15.2",
      quote: "合同当事人应在专用合同条款约定缺陷责任期的具体期限",
      note: "缺陷责任期必须约定具体期限，且最长不超过24个月",
    },
    {
      sourceId: "SRC-GF2017-0201",
      articleNo: "15.3.3",
      quote: "发包人应当在核实后14天内将保证金返还承包人",
      note: "缺陷责任期届满后质保金的返还节点；本样本未约定返还方式",
    },
  ],
  "RISK-01": [
    {
      sourceId: "SRC-GF2017-0201",
      articleNo: "17.3",
      quote:
        "永久工程、已运至施工现场的材料和工程设备的损坏，以及因工程损坏造成的第三人人员伤亡和财产损失由发包人承担",
      note: "永久工程、现场材料设备及第三人损失由发包人承担，不是全部由承包人承担",
    },
    {
      sourceId: "SRC-GF2017-0201",
      articleNo: "17.3",
      quote:
        "因不可抗力影响承包人履行合同约定的义务，已经引起或将引起工期延误的，应当顺延工期，由此导致承包人停工的费用损失由发包人和承包人合理分担，停工期间必须支付的工人工资由发包人承担",
      note: "不可抗力导致工期延误应顺延，停工费用合理分担，工人工资由发包人承担",
    },
  ],
  "SETTLE-01": [
    {
      sourceId: "SRC-BJ1ZY-2026-GAOGU",
      articleNo: "2.3",
      quote: "承包人通常会以约定的违约金过分高于造成的损失为由请求法院调减违约金",
      note: "司法实践说明：限制高估冒算条款原则上有效，但过高违约金可请求调减；这不是 20% 上限的强制规定，不能单独支撑 adopt",
    },
  ],
};

export function citationsForRule(ruleId: string, sources: LoadedSources): SourceCitationType[] {
  const templates = RULE_CITATIONS[ruleId] ?? [];
  return templates.map((t) => {
    const doc = sources.byId.get(t.sourceId);
    if (!doc) throw new Error(`规则 ${ruleId} 引用了不存在的依据源 ${t.sourceId}`);
    const citation = {
      sourceId: doc.id,
      articleNo: t.articleNo,
      quote: t.quote,
      url: doc.url,
      tier: doc.tier,
      version: doc.version,
      effectiveFrom: doc.effectiveFrom,
      note: t.note,
    };
    assertCitationAgainstSource(citation, sources.docs);
    return SourceCitation.parse(citation);
  });
}

export function citationNotes(ruleId: string, sources: LoadedSources): string[] {
  const templates = RULE_CITATIONS[ruleId] ?? [];
  return templates
    .filter((t) => sources.byId.has(t.sourceId))
    .map((t) => `${t.sourceId} 第 ${t.articleNo} 条：${t.note}`);
}
