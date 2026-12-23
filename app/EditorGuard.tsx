import { Component, ReactNode } from "react";
type Props = {
  children: ReactNode;
  word: boolean;
  simple: boolean;
  toggle: () => void;
  close: () => void;
};
export default class EditorGuard extends Component<Props, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <section role="alert">
        <h2>تعذّر عرض المستند بهذا الوضع</h2>
        <p>
          ما زالت تعديلات هذه الجلسة متاحة. جرّب إعادة العرض قبل إغلاق المحرر.
        </p>
        {this.props.word && !this.props.simple && (
          <button className="primary" onClick={this.props.toggle}>
            فتح عرض الفقرات
          </button>
        )}
        <button onClick={() => this.setState({ failed: false })}>
          إعادة العرض
        </button>
        <button onClick={this.props.close}>إغلاق المحرر</button>
      </section>
    );
  }
}
