import type { OfficeSource } from "../src/features/messages/messagePreview";
import type { DemoLanguage } from "./demoData";

export const officeExamples = {
  zh: {
    dingtalk: [
      ["考勤助手", "本周考勤记录已更新，可以核对补卡申请。"],
      ["交付项目群", "小赵：@你 周五演示用的测试环境已经准备好了。"],
      ["审批通知", "你的差旅申请已审批通过。"],
      ["行政部", "[文件] 本周会议室安排.xlsx"],
      ["智能会议", "「交付周会」还有 10 分钟开始。"],
      ["物料采购群", "老许：样品已签收，下午安排开箱。"],
    ],
    feishu: [
      ["设计协作", "小杨：@你 已在新版首屏原型里标了两处待确认。"],
      ["云文档", "苏苏评论了你在《官网改版》里的建议。"],
      ["日历", "「产品同步会」改到明天 14:30。"],
      ["多维表格", "需求跟踪表新增了 3 条待验证记录。"],
      ["品牌项目群", "阿青：[图片] 官网新主图预览"],
      ["公告", "[文件] 新版品牌素材使用规范.pdf"],
    ],
    wecom: [
      ["客户对接群", "李经理：已收到新版方案，明早给你反馈。"],
      ["企业邮箱助手", "你有一封新的客户来信。"],
      ["售后协作", "小吴：@你 周末值班交接已经放到群公告。"],
      ["行政服务", "明天起访客预约请填写楼层和接待人。"],
      ["销售项目组", "[文件] 十二月客户回访计划.xlsx"],
      ["会议通知", "「客户月度回访」将于 16:00 开始。"],
    ],
  },
  en: {
    dingtalk: [
      ["Attendance Assistant", "This week's attendance records are ready. Review your correction requests."],
      ["Delivery Project", "Zhao: @you Friday's demo environment is ready."],
      ["Approvals", "Your travel request was approved."],
      ["Office Admin", "[File] Meeting room schedule.xlsx"],
      ["Meeting Assistant", "Delivery stand-up starts in 10 minutes."],
      ["Purchasing", "Xu: The samples arrived. We'll unpack them this afternoon."],
    ],
    feishu: [
      ["Design Collaboration", "Yang: @you I flagged two spots in the homepage prototype for review."],
      ["Docs", "Su commented on your suggestion in Website Redesign."],
      ["Calendar", "Product Sync moved to 2:30 PM tomorrow."],
      ["Base", "Three new items in the tracker are ready to verify."],
      ["Brand Project", "Qing: [Image] Preview of the new homepage artwork"],
      ["Announcements", "[File] Brand asset guidelines.pdf"],
    ],
    wecom: [
      ["Client Project", "Lee: We received the updated proposal. Feedback tomorrow morning."],
      ["Mail Assistant", "A new email from a client arrived."],
      ["Customer Support", "Wu: @you Weekend handoff notes are pinned in the group."],
      ["Office Services", "Starting tomorrow, enter the floor and host when booking a visitor."],
      ["Sales Team", "[File] December client follow-ups.xlsx"],
      ["Meetings", "Monthly Client Check-in starts at 4 PM."],
    ],
  },
} satisfies Record<DemoLanguage, Record<OfficeSource, [string, string][]>>;
