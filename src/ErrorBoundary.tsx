import { Component, type ErrorInfo, type ReactNode } from "react";
import { t } from "./i18n";

// 界面出错时兜底。没有这层，任意一处渲染抛异常都会让 React 卸载整棵树，
// 用户只看到一片底色，既不知道出了什么事，也没法自己恢复。
// 这里把错误原文和堆栈摆出来，用户能截图反馈，也留一个重载按钮。
interface State {
  error: Error | null;
  stack: string;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null, stack: "" };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    this.setState({ stack: info.componentStack || "" });
    // 保留到控制台，打包后的版本用开发者工具也能看到。
    console.error("[界面错误]", error, info.componentStack);
  }

  render() {
    const { error, stack } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="crash">
        <div className="crash-box">
          <h1>{t("界面出错了")}</h1>
          <p>{t("程序本身还在运行，只是这个页面没能画出来。重载通常可以恢复。")}</p>
          <pre>{String(error?.stack || error?.message || error)}</pre>
          {stack && <details><summary>{t("组件调用栈")}</summary><pre>{stack}</pre></details>}
          <div className="crash-actions">
            <button type="button" onClick={() => window.location.reload()}>{t("重新载入")}</button>
            <button type="button" className="secondary" onClick={() => this.setState({ error: null, stack: "" })}>{t("返回")}</button>
          </div>
        </div>
      </div>
    );
  }
}
