globalThis.Extension = class Extension {
  getInfo() {
    const baudMap = { 9600: 1, 38400: 2, 57600: 3, 76800: 4, 115200: 5, 128000: 6, 250000: 7, 500000: 8, 1000000: 9 };
    return {
      id: "xr-sy15a",
      name: "XR-SY15A",
      description: "幻尔总线舵机。可改 ID、波特率和扭矩，参数表可读写，监控含电流。",
      version: "1.0.0",
      cover: "cover.png",
      baudrates: [9600, 38400, 57600, 76800, 115200, 128000, 250000, 500000, 1000000],
      defaultBaud: 115200,
      scan: { from: 0, to: 253 },
      broadcastId: 254,
      protocol: { family: "v1", txHeader: [255, 255], rxHeader: [255, 245], endian: "big" },
      motion: { min: 0, max: 4096, center: 2048 },
      operations: {
        move: { address: 42, fields: [{ field: "position", size: 2 }] },
        torqueOn: { address: 40, data: [1] },
        torqueOff: { address: 40, data: [0] },
        setId: { address: 5, size: 1 },
        setBaud: { address: 30, size: 1, encode: "map", map: baudMap, apply: "reboot" }
      },
      buttons: [
        { id: "move", group: "motion", label: "转到", key: "btn.move" },
        { id: "torqueOn", group: "motion", label: "使能扭矩", key: "btn.torqueOn" },
        { id: "torqueOff", group: "motion", label: "释放扭矩", key: "btn.torqueOff" },
        { id: "setId", group: "config", label: "修改 ID", input: "id", key: "btn.setId" },
        { id: "setBaud", group: "config", label: "修改波特率", input: "baud", key: "btn.setBaud" }
      ],
      resources: [],
      registers: [
        row(5, "id", "舵机ID", "rw", 1, false, { role: "id" }),
        row(6, "stallProtectionTime", "堵转保护时间", "rw", 1, false),
        row(9, "minAngleLimit", "最小角度限制", "rw", 2, false),
        row(11, "maxAngleLimit", "最大角度限制", "rw", 2, false),
        row(13, "temperatureProtectionThreshold", "温度保护阈值", "rw", 1, false),
        row(14, "minVoltage", "电压下限", "rw", 1, false),
        row(15, "maxVoltage", "电压上限", "rw", 1, false),
        row(16, "maxTorque", "最大扭矩", "rw", 2, false),
        row(19, "unloadCondition", "卸载条件", "rw", 1, false),
        row(20, "centerAdjust", "中位调整", "rw", 2, true),
        row(30, "baud", "波特率", "rw", 1, false, { role: "baud" }),
        row(40, "torqueEnable", "扭矩开关", "rw", 1, false),
        row(42, "targetPosition", "目标位置", "rw", 2, false),
        row(44, "runTime", "运行时间", "rw", 2, false),
        row(46, "current", "当前电流", "r", 2, false, { role: "current", chart: true, chartDefault: false, gauge: { min: 0, max: 5 } }),
        row(48, "lock", "锁标志", "r", 1, false),
        row(56, "position", "当前位置", "r", 2, false, { role: "position", chart: true }),
        row(58, "speed", "当前速度", "r", 2, false, { role: "speed", chart: true }),
        row(62, "voltage", "当前电压", "r", 1, false, { role: "voltage", scale: 0.1, unit: "V", chart: true, chartDefault: false, gauge: { min: 0, max: 12 } }),
        row(63, "temperature", "当前温度", "r", 1, false, { role: "temperature", unit: "℃", chart: true, chartDefault: false, gauge: { min: 0, max: 100 } })
      ]
    };
  }
};

function row(address, id, name, access, size, signed, extra) {
  return Object.assign({ address, id, name, area: "", access, size, signed, scale: 1 }, extra || {});
}
