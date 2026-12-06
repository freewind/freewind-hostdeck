# MCP Servers 行为验收 Traces

本目录中的 `*.spec.json` 是 MCP Servers 页（服务器配置、标准 JSON 导入、连接状态与能力过期提示、破坏性工具二次确认、`timeout-unknown` 结果未知、日志面板显隐与删除防悬空）的语言无关唯一验收契约。
所有实现（前端交互、状态守卫与服务层约束）必须与这些 Trace 保持一致。
