globalThis.Extension = class Extension {
  getInfo() {
    const save = { address: 46, data: [241, 242, 243, 244], id: "broadcast" };
    return {
      id: "xr-s270gab",
      name: "XR-S270GAB",
      description: "瑞晟协议舵机。位置按 0.1°，可改 ID、波特率和扭矩，修改后保存参数。",
      version: "1.0.0",
      cover: "cover.png",
      baudrates: [9600, 19200, 38400, 57600, 115200, 230400, 460800, 500000, 1000000],
      defaultBaud: 115200,
      scan: { from: 0, to: 253 },
      broadcastId: 254,
      protocol: { family: "rc", endian: "little" },
      motion: { min: -1350, max: 1350, center: 0, speed: 1000 },
      operations: {
        move: { address: 65, fields: [{ field: "position", size: 2, signed: true }, { field: "time", size: 2 }] },
        torqueOn: { address: 64, data: [3] },
        torqueOff: { address: 64, data: [0] },
        setId: { address: 16, size: 2, follow: [save] },
        setBaud: { address: 17, size: 2, encode: "div100", follow: [save] },
        factoryReset: { address: 47, data: [241, 242, 243, 244], id: "253" }
      },
      buttons: [
        { id: "move", group: "motion", label: "转到" },
        { id: "torqueOn", group: "motion", label: "使能扭矩" },
        { id: "torqueOff", group: "motion", label: "释放扭矩" },
        { id: "setId", group: "config", label: "修改 ID", input: "id" },
        { id: "setBaud", group: "config", label: "修改波特率", input: "baud" },
        { id: "factoryReset", group: "config", label: "恢复出厂" }
      ],
      resources: [],
      registers: [
        row(16, "ID", "rw", 2, false, { role: "id" }),
        row(17, "波特率", "rw", 2, false, { role: "baud" }),
        row(18, "系统配置项", "rw", 4, false),
        row(19, "角度调整", "rw", 6, true),
        row(20, "角度限制", "rw", 8, true),
        row(22, "最大转动速度", "rw", 2, false),
        row(23, "最大工作电流", "rw", 2, false),
        row(24, "最大PWM输出", "rw", 2, false),
        row(43, "PID参数", "rw", 6, true),
        row(48, "堵转保护时间", "rw", 2, false),
        row(49, "电压保护阈值", "rw", 4, false),
        row(51, "温度保护阈值", "rw", 2, true),
        row(64, "扭矩开关", "rw", 1, false),
        row(65, "舵机转动_时间", "rw", 4, true),
        row(71, "舵机模式设置", "rw", 2, false),
        row(80, "当前状态", "r", 1, false),
        row(81, "当前位置", "rw", 2, true, { role: "position", chart: true, unit: "0.1°" }),
        row(82, "当前速度", "r", 2, true, { role: "speed", chart: true }),
        row(84, "当前电压", "r", 2, true, { role: "voltage", scale: 0.1, unit: "V", chart: true, chartDefault: false, gauge: { min: 0, max: 16 } }),
        row(85, "当前温度", "r", 2, true, { role: "temperature", scale: 0.1, unit: "℃", chart: true, chartDefault: false, gauge: { min: 0, max: 100 } })
      ]
    };
  }
};

function row(address, name, access, size, signed, extra) {
  return Object.assign({ address, name, area: "", access, size, signed, scale: 1 }, extra || {});
}
