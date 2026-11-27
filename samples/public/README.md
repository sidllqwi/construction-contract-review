# 公开合同回归样本

本目录只保留**脱敏后的 Markdown**，用于规则定位回归；原始 PDF/TXT 和 `raw/` 不进入版本库。

## 样本

| 样本 | 来源 | 用途 |
|---|---|---|
| 北京东城 2025 实际合同 | [北京市政府采购网](http://www.ccgp-beijing.gov.cn/content_file/xxgg/qjxxgg/qjhtgg/2025/4/9a6aecaba9fe4f97a4f97014a38f245e.pdf) | 192 条 / 76 页；验证 `CHG-02` 定位到 10.4.1 |
| 六安实际合同 | [六安市政府](https://www.luan.gov.cn/group1/M00/0B/5B/wKgSGWOAF3GAQ3ReABLBxIFpES4373.pdf) | 199 条 / 78 页；验证 `CHG-02` 定位到 10.4.2 |
| 汝州河南师范大学宿舍项目 | [汝州市政府采购](https://ruzhou.zfcg.henan.gov.cn/cmsweb81e27e/nas/webfile2024/henan/rootfiles/2025/11/18/f6398a5ca9c647c3b1dc2f68108d6f2e.pdf) | PDF 无文本层，作为 OCR 边界样本，不参与当前解析测试 |

## 脱敏口径

- 已删除/替换姓名、身份证号、联系电话、电子邮箱、通信地址、建造师注册证书号等个人字段。
- 条款编号、页码、规则文本、金额和期限保留，保证规则回归仍可复算。
- 原始文件只在本机 `raw/`，不提交到仓库；如需重新生成，使用 `scripts/public-contract-to-md.mjs`。

## 复现

```bash
npm run scan -- samples/public/北京-东城合同-DC02-2025.md
npm run scan -- samples/public/六安-建设工程施工合同-GF2017.md
npm test -- src/__tests__/public-contracts.test.ts
```

这两份合同只验证规则定位和 span 回切，不代表模型在真实合同上的全量准确率。
