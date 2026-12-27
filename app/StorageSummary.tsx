type Row = Record<string, any>;
export const bytes = (n: number) => {
  if (!Number.isFinite(n) || n < 0) return "غير متاح";
  const unit = n >= 1e12 ? 4 : n >= 1e9 ? 3 : n >= 1e6 ? 2 : n >= 1e3 ? 1 : 0;
  return (
    (n / 1000 ** unit).toLocaleString("en-US", { maximumFractionDigits: 2 }) +
    " " +
    ["B", "KB", "MB", "GB", "TB"][unit]
  );
};
export default function StorageSummary({
  usage,
  users,
}: {
  usage?: Row;
  users: Row[];
}) {
  const total = users.reduce((sum, u) => sum + u.bytes, 0);
  const used = usage?.storage?.usage;
  const limit = Number(usage?.storage?.limit);
  const credits = usage?.credits;
  const known = Number.isFinite(used) && limit > 0;
  return (
    <div className="storageSummary">
      <div>
        <span>الحسابات النشطة</span>
        <strong>
          {users.filter((v) => v.enabled).length} من أصل {users.length}
        </strong>
        <small>تشمل حسابات الإدارة</small>
      </div>
      <div>
        <span>إجمالي ملفات المستخدمين</span>
        <strong>
          <bdi>{bytes(total)}</bdi>
        </strong>
        <small>
          {users.reduce((sum, u) => sum + u.count, 0)} ملفًا في جميع المساحات
        </small>
      </div>
      <div>
        <span>مساحة Cloudinary</span>
        <strong>
          <bdi>{bytes(used)}</bdi>
          {known && (
            <>
              {" "}
              من أصل <bdi>{bytes(limit)}</bdi>
            </>
          )}
        </strong>
        {known ? (
          <>
            <progress
              aria-label="استهلاك التخزين"
              max={limit}
              value={Math.min(used, limit)}
            />
            <small>
              المتبقي <bdi>{bytes(Math.max(0, limit - used))}</bdi>
            </small>
          </>
        ) : (
          <small>حد التخزين بالبايت غير متاح</small>
        )}
        {credits?.usage != null && (
          <small>
            الأرصدة المستخدمة <bdi>{Number(credits.usage).toFixed(2)}</bdi>
            {credits.limit > 0 && (
              <>
                {" "}
                من أصل <bdi>{credits.limit}</bdi>
              </>
            )}
          </small>
        )}
        {usage?.time && (
          <small>
            تحديث{" "}
            {new Date(usage.time).toLocaleString("ar-SA", {
              dateStyle: "short",
              timeStyle: "short",
            })}
          </small>
        )}
      </div>
    </div>
  );
}
