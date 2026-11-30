globalThis.Extension = class Extension {
  getInfo() {
    const save = { address: 46, data: [241, 242, 243, 244] };
    return {
      id: "xr-s270g",
      name: "XR-S270G",
      description: "协议 2 舵机。可改 ID、波特率、扭矩和中值，修改后会保存参数。监控含电流。",
      version: "1.0.1",
      cover: "cover.png",
      baudrates: [9600, 19200, 38400, 57600, 115200, 230400, 460800, 500000],
      defaultBaud: 500000,
      scan: { from: 0, to: 253 },
      broadcastId: 254,
      protocol: { family: "v2", endian: "little" },
      motion: { min: -1350, max: 1350, center: 0 },
      operations: {
        move: { address: 65, fields: [{ field: "position", size: 4, signed: true }] },
        torqueOn: { address: 64, data: [3] },
        torqueOff: { address: 64, data: [0] },
        setCenter: { address: 22, data: [165, 165] },
        setId: { address: 16, size: 2, follow: [{ ...save, id: "new" }] },
        setBaud: { address: 17, size: 2, encode: "div100", apply: "reboot", follow: [save] },
        factoryReset: { address: 47, data: [241, 242], id: "broadcast" }
      },
      buttons: [
        { id: "move", group: "motion", label: "转到" },
        { id: "torqueOn", group: "motion", label: "使能扭矩" },
        { id: "torqueOff", group: "motion", label: "释放扭矩" },
        { id: "setCenter", group: "config", label: "设置中值" },
        { id: "setId", group: "config", label: "修改 ID", input: "id" },
        { id: "setBaud", group: "config", label: "修改波特率", input: "baud" },
        { id: "factoryReset", group: "config", label: "恢复出厂" },
        { id: "extra:silenceResponse", group: "config", label: "关闭写应答" }
      ],
      extraActions: [
        {
          id: "silenceResponse",
          label: "关闭写应答",
          writes: [{ address: 18, data: [48, 0, 0, 0] }, save]
        }
      ],
      resources: [],
      registers: [
        row(16, "ID", "rw", 2, false, { role: "id" }),
        row(17, "波特率", "rw", 2, false, { role: "baud" }),
        row(20, "角度限制(0.1°)", "rw", 2, false),
        row(21, "应答延迟时间(50us)", "rw", 2, false),
        row(22, "最大转动速度", "rw", 2, false),
        row(23, "最大工作电流(0.1A)", "rw", 2, false),
        row(24, "最大PWM输出", "rw", 2, false),
        row(25, "控制精度(0.1°)", "rw", 2, false),
        row(48, "堵转保护检测时间(0.1s)", "rw", 2, false),
        row(49, "电压保护阈值(0.1V)", "rw", 4, false),
        row(50, "电流保护阈值(0.1A)", "rw", 4, false),
        row(51, "温度保护阈值(0.1℃)", "rw", 2, false),
        row(64, "扭矩开关", "rw", 2, false),
        row(65, "目标位置", "rw", 4, true),
        row(80, "当前状态", "r", 1, false),
        row(81, "当前位置", "rw", 2, true, { role: "position", chart: true }),
        row(82, "当前速度", "r", 2, true, { role: "speed", chart: true }),
        row(83, "当前电流", "r", 2, false, { role: "current", scale: 0.1, chart: true, chartDefault: false, gauge: { min: 0, max: 20 } }),
        row(84, "当前电压", "r", 2, false, { role: "voltage", scale: 0.1, unit: "V", chart: true, chartDefault: false, gauge: { min: 0, max: 12 } }),
        row(85, "当前温度", "r", 2, false, { role: "temperature", scale: 0.1, unit: "℃", chart: true, chartDefault: false, gauge: { min: 0, max: 100 } })
      ]
    };
  }
};

function row(address, name, access, size, signed, extra) {
  return Object.assign({ address, name, area: "", access, size, signed, scale: 1 }, extra || {});
}
