import { RevisionSuggestion, type ReviewFinding } from "../contracts/review";

export const REVISION_MODEL = "deterministic:revision-template-v1";

type Template = {
    directions: string[];
    sideEffects: string[];
};

/**
 * SKU-R2 只做“方向级”建议：不改写完整条款，不冒充模型生成 redline。
 * 模板只针对已 adopt 且有条文锚的 finding；unknown 规则走保守兜底。
 */
const TEMPLATES: Record<string, Template> = {
  "PAY-01": {
    directions: [
      "删除“以收到建设单位付款为前提”的表述，改为发包人按合同节点直接付款。",
      "如果保留背靠背安排，明确发包人收到第三方款项后的最长付款期限和逾期利息。",
      "把发包人的付款义务与承包人的催收义务分开，避免承包人承担第三方信用风险。",
    ],
    sideEffects: [
      "发包人可能要求提高合同价或增加担保。",
      "直接引用最高法批复前，要确认承包人属于中小企业、发包人属于大型企业或机关事业单位。",
    ],
  },
  "PAY-03": {
    directions: [
      "将质量保证金总预留比例降到不超过 3%，并写明计算基数。",
      "明确缺陷责任期届满后的返还节点、申请材料和逾期返还责任。",
      "允许以银行保函或工程质量保险替代现金预留，减少现金流占用。",
    ],
    sideEffects: ["比例下调可能提高发包人的履约担忧，需要同步约定保修责任。"],
  },
  "TIME-02": {
    directions: [
      "工期违约金按日费率保留，但设置累计上限（如合同价的 5%–10%），超过部分不再计取。",
      "区分承包人原因、发包人原因和不可抗力造成的工期延误，分别约定顺延和费用。",
      "增加违约金与实际损失关系的复核机制，避免约定明显过高后被请求调减。",
    ],
    sideEffects: ["设置上限会降低对承包人的约束，发包人可能要求其他履约保障。"],
  },
  "QTY-01": {
    directions: [
      "按 GF-2017-0201 第 1.13 条建立清单偏差修正机制：超出专用条款约定范围时调整综合单价。",
      "把 ±10% 阈值、调整公式、计量周期和争议处理写成可计算规则，不只写“按原单价”。",
      "约定发包人或监理逾期核对工程量的后果，避免计量争议拖到结算。",
    ],
    sideEffects: ["调整单价可能增加发包人成本；需要明确基准价和风险范围。"],
  },
  "MISS-01": {
    directions: [
      "在专用合同条款写明缺陷责任期的具体期限，最长不超过 24 个月，并明确自工程通过竣工验收之日起计算。",
      "补充缺陷责任期届满后的质保金返还程序：承包人申请、发包人 14 天内核实并返还，逾期承担违约责任。",
      "区分承包人原因、他人原因造成缺陷的维修费用与质保金扣除，避免把非承包人责任也扣到保证金里。",
    ],
    sideEffects: [
      "明确返还节点会压缩发包人占用质保金的空间，可能换来更严格的保修责任或保函要求。",
      "缺陷责任期与保修期是两个期限，修改时不要把两者的起算点和长度混在一起。",
    ],
  },
  "RISK-01": {
    directions: [
      "按 GF-2017-0201 第 17.3.2 条重写损失分担：永久工程、现场材料设备及第三人损失由发包人承担，承包人施工设备由承包人承担。",
      "明确不可抗力导致工期延误应当顺延，停工费用由双方合理分担，停工期间必须支付的工人工资由发包人承担。",
      "删除“不得提出费用补偿或工期顺延”的绝对表述，并补充通知、证据、减损和迟延履行不免责的机制。",
    ],
    sideEffects: [
      "发包人可能要求承包人投保或设置费用上限，需要结合项目风险水平单独谈判。",
      "不可抗力与异常恶劣气候、不利物质条件边界不同，修改时要避免把三者混为一条。",
    ],
  },
};

const FALLBACK: Template = {
  directions: [
    "把原条款中的责任边界改写成可测量、可执行的条件，而不是笼统表述。",
    "补充与示范文本或法规一致的时限、计价或救济机制，并写明逾期后果。",
    "同步检查配套条款，避免只改单条造成前后矛盾。",
  ],
  sideEffects: ["该规则暂无专用模板；需要人工确认修改方向是否适用于本项目。"],
};

export function templateForRule(ruleId: string): Template {
  return TEMPLATES[ruleId] ?? FALLBACK;
}

/** 只给 adopt 且有条文锚的 finding 生成方向；downgrade/hold/drop 不硬出建议。 */
export function buildRevisionSuggestions(findings: ReviewFinding[]): RevisionSuggestion[] {
  return findings
    .filter((f) => f.review.decision === "adopt" && f.sourceCitations.length > 0)
    .map((finding) => {
      const template = templateForRule(finding.ruleId);
      return RevisionSuggestion.parse({
        id: `REV-${finding.id}`,
        findingId: finding.id,
        originalAnchor: finding.contractAnchor,
        direction: template.directions,
        sourceCitations: finding.sourceCitations,
        sideEffects: template.sideEffects,
        requiresHumanReview: true,
        model: REVISION_MODEL,
      });
    });
}
