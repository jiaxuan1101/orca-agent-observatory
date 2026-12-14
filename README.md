# 三体观测台 · Orca Agent Observatory

A local, read-only 3D status dashboard for Orca on Windows. Open demo.html for an offline preview with entirely synthetic data.

一个给 Orca 的本机只读总控台。把 Codex、Antigravity 和 MiMo Code 放进同一张可交互星图：星球代表 Agent，会话卫星来自 Orca 的已识别会话，工作脉冲反映 Orca 报告的工作状态。进程数单列，不拿它推断任务在跑。

## 先看演示

下载仓库后双击 [demo.html](demo.html)。示例数据完全虚构，不需要 Orca、Node.js 或网络。可以拖动观察星图、切换星球、暂停动画、筛选记录。

## 连接本机 Orca

目前只支持 Windows。需要已安装 Orca（默认安装路径）和 Node.js；项目曾使用 Node.js 26.4、Orca 1.4.304–1.4.307 验证。无 npm 依赖。

```powershell
node center.cjs start
# 浏览器打开 http://127.0.0.1:17863/
node center.cjs stop
```

- 实时状态来自本机 Orca CLI。Orca 未上报的会话显示为不可见，不等同于没有任务。
- 历史面板只显示本机 Orca 数据库的汇总计数与时间。内部数据库结构可能随版本变化，不可读时显示未知。
- 服务仅绑定 IPv4 回环地址，未提供远程登录或任务控制；同一台机器的其他本地用户仍可能访问。不要做端口转发。
- 不读取聊天正文，不展示原始会话 ID，也不采集 Token 或额度。不会派发、取消或审批 Agent 任务。
- 本项目不是 Orca 或 TriBody-Agents 官方产品。

## 验证

```powershell
node verify.cjs
node verify-demo.cjs
# 在本机服务运行时，额外验证 HTTP 路由与快照：
node verify.cjs --live
```

## 来源与许可

本项目采用 MIT。星图的部分投影和绘制逻辑源自 [AFangTeam/TriBody-Agents 的 orbit.js](https://github.com/AFangTeam/TriBody-Agents/blob/be4735f8fa699cf634e3b490b98ecb7a97ade9dd/web/orbit.js)，并保留 [上游 MIT 许可及版权声明](LICENSE-TriBody.txt)。Orca 的本机查询使用 [Orca CLI](https://orca.dev/docs/cli/reference)。
