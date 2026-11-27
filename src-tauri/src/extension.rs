use boa_engine::{Context, Source};

use crate::model::{ExtensionInfo, JsRecipe};

pub fn load_info(source: &str) -> Result<ExtensionInfo, String> {
    let json = eval_string(
        source,
        r#"
        const Ext = globalThis.Extension;
        if (!Ext) throw new Error("扩展需要把类赋给 globalThis.Extension");
        const ext = typeof Ext === "function" ? new Ext() : Ext;
        if (!ext.getInfo) throw new Error("扩展缺少 getInfo()");
        JSON.stringify(ext.getInfo());
        "#,
    )?;
    serde_json::from_str(&json).map_err(|err| format!("扩展 getInfo() 无法解析：{err}"))
}

pub fn call_recipe(source: &str, method: &str, args_json: &str) -> Result<Option<JsRecipe>, String> {
    if !method.chars().all(|ch| ch.is_ascii_alphanumeric() || ch == '_') {
        return Err("扩展函数名不合法".into());
    }
    let code = format!(
        r#"
        const Ext = globalThis.Extension;
        const ext = typeof Ext === "function" ? new Ext() : Ext;
        if (typeof ext.{method} !== "function") "null";
        else {{
          const value = ext.{method}({args_json});
          value === undefined ? "null" : JSON.stringify(value);
        }}
        "#
    );
    let json = eval_string(source, &code)?;
    if json == "null" {
        return Ok(None);
    }
    serde_json::from_str(&json)
        .map(Some)
        .map_err(|err| format!("扩展 {method} 返回值无法解析：{err}"))
}

fn eval_string(source: &str, code: &str) -> Result<String, String> {
    let mut context = Context::default();
    context
        .eval(Source::from_bytes(source))
        .map_err(|err| format!("扩展脚本执行失败：{err}"))?;
    let value = context
        .eval(Source::from_bytes(code))
        .map_err(|err| format!("扩展调用失败：{err}"))?;
    value
        .to_string(&mut context)
        .map_err(|err| format!("扩展结果无法读取：{err}"))
        .map(|text| text.to_std_string_escaped())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sample_extension_declares_current() {
        let source = include_str!("../../extensions/xr-3230/extension.js");
        let info = load_info(source).unwrap();
        assert_eq!(info.id, "xr-3230");
        assert!(info.registers.iter().any(|item| item.role == "current" && item.chart));
        assert!(info.operations.move_to.is_some());
        assert!(info.operations.unlock_eprom.is_some());
    }

    #[test]
    fn every_shipped_extension_loads() {
        for source in [
            include_str!("../../extensions/xr-3230/extension.js"),
            include_str!("../../extensions/xr-d029/extension.js"),
            include_str!("../../extensions/xr-s270/extension.js"),
            include_str!("../../extensions/xr-sy15a/extension.js"),
            include_str!("../../extensions/xr-gdc/extension.js"),
            include_str!("../../extensions/xr-s270e/extension.js"),
            include_str!("../../extensions/xr-s270gab/extension.js"),
        ] {
            let info = load_info(source).unwrap();
            assert!(!info.registers.is_empty(), "{}", info.id);
            assert!(info.operations.move_to.is_some(), "{}", info.id);
        }
    }
}
