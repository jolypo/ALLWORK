import { useState } from "react";
export default function AccountForm({
  submit,
}: {
  submit: (data: { login: string; password: string }) => Promise<boolean>;
}) {
  const [busy, setBusy] = useState(false);
  const [open, show] = useState(false);
  if (!open)
    return (
      <button className="primary" onClick={() => show(true)}>
        إضافة مستخدم
      </button>
    );
  return (
    <form
      className="accountForm"
      onSubmit={async (e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        setBusy(true);
        try {
          if (
            await submit({
              login: String(data.get("login")).trim(),
              password: String(data.get("password")),
            })
          )
            show(false);
        } finally {
          setBusy(false);
        }
      }}
    >
      <h3>إضافة مستخدم</h3>
      <label>
        اسم المستخدم
        <input
          name="login"
          dir="auto"
          autoComplete="off"
          required
          maxLength={100}
          pattern=".*\S.*"
        />
      </label>
      <label>
        كلمة المرور المؤقتة
        <input
          name="password"
          type="password"
          autoComplete="new-password"
          required
          minLength={12}
          dir="auto"
        />
      </label>
      <small>
        استخدم 12 حرفًا على الأقل وبحد أقصى 72 بايت. سيغيّر المستخدم كلمة المرور
        عند أول دخول.
      </small>
      <div className="actions">
        <button className="primary" disabled={busy}>
          {busy ? "جارٍ الإنشاء…" : "إنشاء الحساب"}
        </button>
        <button type="button" disabled={busy} onClick={() => show(false)}>
          إلغاء
        </button>
      </div>
    </form>
  );
}
