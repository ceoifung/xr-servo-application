# 扩展工作台与开放协议 API 2

在「订阅 → 新建扩展」创建项目；「编写扩展」恢复上次草稿。已有本地项目可点「编辑」。工作台的默认报文是演示布局，请按设备协议资料填写。

## 编写与测试

1. 填写唯一 ID、型号、版本、串口格式、扫描范围与运动范围。
2. 分别填写发送、接收帧头与帧尾。字段表支持 ID、长度、指令、地址、参数宽度、动态数据、校验、固定字节、错误状态；用上下按钮排列。字段支持 1–4 字节及独立字节序。
3. 长度值为**未转义完整帧长度 + 配置偏移**，包含帧头、校验及帧尾。接收反向计算；也可删除长度字段并指定固定完整帧长。动态数据占用剩余部分。
4. 选择无校验、累加和、取反、异或、参数化 CRC 或自定义脚本。CRC 的 poly 使用正常方向多项式，最高项省略；例如 CRC-16/MODBUS：width=16、poly=0x8005、init=0xFFFF、refin/refout=true、xorout=0、小端输出。CRC-32/ISO-HDLC：width=32、poly=0x04C11DB7、init/xorout=0xFFFFFFFF、refin/refout=true。
5. 校验覆盖使用未转义完整帧的 0 起始偏移，起点包含、终点排除；终点 `checksum` 表示校验字段之前。负偏移从帧尾倒数。覆盖区间不能包含校验字段；残差校验等特殊规则使用高级编解码。
6. 转义在计算长度和校验后进行，范围是帧头、帧尾之间的全部字节。启用时，将保留字节转换为 `转义字节, 原字节 XOR 异或值`。其他转义规则交给高级脚本。
7. 参数表定义地址、类型、字节数、权限、单位、比例与偏移。整数支持最多 6 字节，float32/float64 分别为 4/8 字节。显示值 = 原始值 × 比例 + 偏移。高级参数配置可填写 min/max、role、chartDefault、gauge、endian。CSV 支持逗号/Tab 与引号，不带表头；顺序见界面。
8. 指令映射保留 ping/readRegister/writeRegister；额外标识显示为控制按钮。valueFrom 可引用位置、速度、加速度、新 ID、波特率；address 指向相应参数，用其类型、比例编码。更复杂负载可覆盖 encode。
9. 报文测试中的接收数据一行一块，可模拟半包、粘包、噪声、错误 ID/指令/校验。结果显示 needMore、discard、frame、消耗字节数与解码值。可保存测试向量、填写期望发送帧/解码值/错误并运行全部测试。
10. 保存草稿只写本机；本地试用加入型号库，不自动连接或发送数据；导出 `.xrpkg` 后可重新打开继续编辑。

## 自定义校验

选择「自定义 JavaScript」，填写函数体和返回字节数。输入 `bytes` 是配置覆盖范围的字节数组，`context` 是本次请求上下文。可以任意组合算法，返回的字节序也由函数负责。例如双累加校验：

```js
let a = 0, b = 0;
for (const byte of bytes) {
  a = (a + byte) & 255;
  b = (b + a) & 255;
}
return [a, b];
```

函数异常、返回非字节或长度不符直接失败，主程序不会改用其他 CRC。

## 手写 API 2

将类或对象赋给 `globalThis.Extension`。getInfo 返回已有型号信息结构，并明确声明 `apiVersion: 2`、`protocol.family: "script"`。apiVersion 描述接口，不代表协议或 CRC。寄存器地址和设备 ID 可以为 32 位无符号整数。无 apiVersion 的旧扩展仍走原有 v1/v2/rc/旧 custom 适配。

必需接口：

```js
encode({ operation, args })
// → { tx: [字节...], expectResponse: true/false,
//     timeoutMs: 100, context: 任意可 JSON 序列化数据 }

decode({ buffer, context })
// → { status: "needMore", consumed: 0 }
// 或 { status: "discard", consumed: 正整数, error?: "校验失败" }
// 或 { status: "frame", consumed: 正整数,
//      matched: true/false, value: 解码结果, error?: "设备错误" }
```

operation 为 ping/readRegister/writeRegister 或控制动作标识。args 包含 id；读取包含 address/register，写入包含 address/register/value；动作包含 position/speed/accel/newId/baud。扩展对数值与字节转换负责。readRegister 的 value 为有限数值；ping 成功建议返回 true；其他动作可返回 null。

decode 必须自行验证校验、帧格式、设备 ID、指令、地址或序列号。完整帧/丢弃操作必须推进缓冲区；主程序保留剩余字节。`matched:false` 的帧跳过；discard.error 记录为失败原因，超时时返回；frame.error 立即失败。请求要求响应时，超时不会算作写入成功。协议没有序列号时，应在扩展中考虑迟到应答的匹配规则。

可选 plan 接口：

```js
plan({operation, args})
// null → 直接 encode 原请求
// 或依次执行：
return [
  {kind: "request", request: {operation: "writeRegister", args: {...args, address: 40, value: 0}}},
  {kind: "request", request: {operation: "writeRegister", args: {...args, address: 5, value: args.newId}}},
  {kind: "delay", ms: 20},
  {kind: "baud", baud: args.baud},
  {kind: "request", request: {operation: "writeRegister", args: {...args, id: args.newId, address: 40, value: 1}}}
];
```

表单动作 steps 使用 `{kind:"request",operation:"writeRegister",address:40,value:0,target:"same"}`，也支持 `from:"newId"` 等引用；target 可为 same/new/broadcast。表单运行时会转换成上面的请求。高级 plan 直接返回运行时请求结构。动作预览显示实际请求步骤，接收测试针对第一个请求；多步应答分别为对应操作建立测试向量。

运行时每次安装创建独立 Boa 实例，持续用于后续请求；上下文在线程内保留，串口由主程序持有。没有 DOM、文件或网络 API。循环上限 200000、递归上限 64、栈限制 16384、源码/单次返回文本约 2 MB，收发缓冲 16384 字节、单次响应超时 1–10000ms、动作最多 64 步且总延时不超过 10 秒。这些是资源约束，不是完整的恶意代码内存隔离；只安装可信来源扩展。

桌面预览与实际传输使用同一 Boa 编解码入口。浏览器开发预览使用独立 Worker（3 秒后终止），发布前应在桌面预览复核，不能依赖浏览器专属 API。

## 包格式

```text
manifest.json     formatVersion/apiVersion/minAppVersion/id/version/entry/project/tests
project.json      表单与高级函数体，可重新编辑
extension.js      单一完整入口，包含算法与辅助逻辑
tests.json        报文测试向量
cover.png        可选，也支持 jpg/webp
resources/       可选本地资料
```

未知运行时/包版本明确拒绝。包限制为 128 个文件、解压合计 16 MB；拒绝绝对路径和 `..`。导出保留资源及其他安全路径文件。旧 `.js` 或仅 extension.js/cover 的旧包继续导入，手写脚本没有 project.json 时不会自动反向解析成表单。PDF、文字和图片资源可从资料页打开，其他资源下载到本机。

## 回归命令

```powershell
node --test tests/extensions.test.mjs
cargo test --manifest-path src-tauri/Cargo.toml --lib
npx tsc --noEmit
npm run vite:build
```

JS 测试验证标准 CRC、独立自定义算法、宽地址、浮点偏移、转义与包往返；并生成 tests/fixtures 中的演示协议，Rust 在 Boa 和模拟串口上运行同一份脚本。旧七型号仍加载并保留原协议金帧测试。真机电气与协议时序需要对应设备验证。
