globalThis.Extension = class Extension {
  getInfo() {
    return {
      id: "xr-s270e",
      name: "XR-S270E",
      description: "德晟总线舵机。可设置中值，改 ID、波特率和扭矩。中值重新上电后生效。",
      version: "1.0.0",
      cover: "cover.png",
      baudrates: [9600, 19200, 38400, 57600, 115200, 230400, 460800, 500000, 1000000],
      defaultBaud: 115200,
      scan: { from: 0, to: 253 },
      broadcastId: 254,
      protocol: { family: "v1", txHeader: [249, 255], rxHeader: [249, 245], endian: "little" },
      motion: { min: -1350, max: 1350, center: 0 },
      operations: {
        move: { address: 101, fields: [{ field: "position", size: 4, signed: true }] },
        torqueOn: { address: 100, data: [2] },
        torqueOff: { address: 100, data: [0] },
        setCenter: { address: 24, data: [0] },
        setId: { address: 15, size: 1 },
        setBaud: { address: 16, size: 2, encode: "div100", apply: "reboot" },
        factoryReset: { address: 3, data: [2], id: "broadcast" }
      },
      buttons: [
        { id: "move", group: "motion", label: "转到", key: "btn.move" },
        { id: "torqueOn", group: "motion", label: "使能扭矩", key: "btn.torqueOn" },
        { id: "torqueOff", group: "motion", label: "释放扭矩", key: "btn.torqueOff" },
        { id: "setCenter", group: "config", label: "设置中值", key: "btn.setCenter" },
        { id: "setId", group: "config", label: "修改 ID", input: "id", key: "btn.setId" },
        { id: "setBaud", group: "config", label: "修改波特率", input: "baud", key: "btn.setBaud" },
        { id: "factoryReset", group: "config", label: "恢复出厂", key: "btn.factoryReset" }
      ],
      resources: [
        { name: "通信协议", url: "https://ceoifung.github.io/servo_sdk/docs/%E5%B0%8FR%E7%A7%91%E6%8A%80XR%20S270%E4%B8%B2%E5%8F%A3%E6%80%BB%E7%BA%BF%E8%88%B5%E6%9C%BA%E9%80%9A%E4%BF%A1%E5%8D%8F%E8%AE%AE.pdf", key: "res.protocol" }
      ],
      registers: [
        row(15, "id", "舵机ID号", "rw", 1, false, { role: "id" }),
        row(16, "baud", "通信波特率", "rw", 2, false, { role: "baud" }),
        row(17, "systemConfig", "系统配置参数", "rw", 1, false),
        row(18, "replyDelay", "应答等待延时", "rw", 2, false),
        row(19, "maxOutputTorque", "最大输出扭矩", "rw", 2, false),
        row(20, "maxOutputCurrent", "最大输出电流", "rw", 2, false),
        row(21, "maxSpeed", "最大转动速度", "rw", 2, false),
        row(22, "zeroOffsetPrimary", "一级零位偏移", "r", 2, true),
        row(23, "zeroOffsetSecondary", "二级零位偏移", "rw", 2, true),
        row(25, "minAngleLimit", "最小转动角度限制", "rw", 2, true),
        row(26, "maxAngleLimit", "最大转动角度限制", "rw", 2, true),
        row(28, "lockedMaxTorque", "锁舵时最大输出扭矩", "rw", 2, false),
        row(50, "protectionEnable", "异常保护使能开关", "rw", 1, false),
        row(51, "protectionReleaseMode", "异常保护解除方式", "rw", 1, false),
        row(52, "protectionStatus", "异常保护时舵机状态", "rw", 1, false),
        row(60, "voltageThreshold", "电压异常阈值(V)", "rw", 1, false),
        row(61, "temperatureThreshold", "温度异常阈值", "rw", 1, false),
        row(62, "currentThreshold", "电流异常阈值(mA)", "rw", 1, false),
        row(63, "stallThreshold", "堵转/过载异常阈值", "rw", 1, false),
        row(70, "position", "当前位置(0.1°)", "rw", 4, true, { role: "position", chart: true }),
        row(71, "speed", "当前速度", "r", 2, true, { role: "speed", chart: true }),
        row(72, "current", "当前电流", "r", 2, true, { role: "current", scale: 0.01, chart: true, chartDefault: false, gauge: { min: 0, max: 20 } }),
        row(73, "torque", "当前扭矩(PWM)", "r", 2, true, { role: "torque", chart: true }),
        row(74, "temperature", "当前温度(℃)", "r", 2, true, { role: "temperature", unit: "℃", chart: true, chartDefault: false, gauge: { min: 0, max: 100 } }),
        row(75, "voltage", "当前电压(mV)", "r", 2, true, { role: "voltage", scale: 0.001, unit: "V", chart: true, chartDefault: false, gauge: { min: 0, max: 12 } }),
        row(76, "positionDeviation", "当前位置偏差", "r", 4, true),
        row(77, "currentRunTime", "当前转动时间", "r", 4, false),
        row(90, "controlMode", "控制模式", "rw", 1, false),
        row(91, "currentTorqueLimit", "当前扭矩限制", "rw", 2, false),
        row(92, "currentCurrentLimit", "当前电流限制", "rw", 2, false),
        row(93, "currentSpeedLimit", "当前速度限制", "rw", 2, false),
        row(100, "torqueEnable", "扭矩开关", "rw", 1, false)
      ]
    };
  }
};

function row(address, id, name, access, size, signed, extra) {
  return Object.assign({ address, id, name, area: "", access, size, signed, scale: 1 }, extra || {});
}
