# Tasks 行为验收 Traces

本目录中的 `*.spec.json` 是任务中心（`TaskCenter`）、写操作防重入与 5 秒阈值切换（`useTaskAction`）、以及离线/后台切回前台核实恢复（`useTaskRecovery`）的语言无关唯一验收契约。
所有实现必须与这些 Trace 保持一致。
