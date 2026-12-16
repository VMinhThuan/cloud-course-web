import { CircleCheck, Download, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { api, primeCsrf } from '../../services/api';
import type { LessonMaterial, Submission } from '../../types';

function downloadUrl(materialId: string, submission: Submission) {
  return `${api.defaults.baseURL}/materials/${materialId}/submissions/${submission._id}/file`;
}

export function HomeworkSubmission({
  item,
  onSaved,
}: {
  item: LessonMaterial;
  onSaved: (submission: Submission) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File>();
  const [busy, setBusy] = useState(false);
  const saved = item.submission;

  async function submit() {
    if (!file || busy) return;
    setBusy(true);
    try {
      await primeCsrf();
      const { data } = await api.put<{ data: Submission }>(`/materials/${item.id}/submission`, file, {
        params: { filename: file.name },
        headers: { 'Content-Type': 'application/octet-stream' },
      });
      onSaved(data.data);
      setFile(undefined);
      toast.success(`Đã nộp bài “${item.title}”.`);
    } catch {
      toast.error('Chưa lưu được bài làm. Hãy kiểm tra tệp và thử lại.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="homework-submit" role="group" aria-label={`Nộp bài cho ${item.title}`}>
      <div aria-live="polite">
        {saved ? (
          <>
            <strong>
              <CircleCheck size={16} /> Đã hoàn thành
            </strong>
            <a href={downloadUrl(item.id, saved)}>
              <Download size={14} />
              {saved.filename}
            </a>
            <time dateTime={saved.submittedAt}>{new Date(saved.submittedAt).toLocaleString('vi-VN')}</time>
          </>
        ) : (
          <strong>Chưa nộp bài</strong>
        )}
        {file ? (
          <span>
            {file.name}
            {saved && ' · Tệp này sẽ thay bài đã nộp'}
          </span>
        ) : (
          <span>PDF, JPG hoặc PNG · Tối đa 4 MB</span>
        )}
      </div>
      <input
        ref={input}
        hidden
        type="file"
        accept=".pdf,.jpg,.jpeg,.png"
        onChange={(event) => {
          const next = event.target.files?.[0];
          event.target.value = '';
          if (!next) return;
          if (!/\.(pdf|jpe?g|png)$/i.test(next.name) || !next.size || next.size > 4 * 1024 * 1024) {
            setFile(undefined);
            toast.error('Hãy chọn tệp PDF, JPG hoặc PNG có nội dung, tối đa 4 MB.');
            return;
          }
          setFile(next);
        }}
      />
      <button disabled={busy} onClick={() => input.current?.click()}>
        {file ? 'Đổi tệp' : saved ? 'Chọn tệp mới' : 'Chọn tệp'}
      </button>
      {(!saved || file) && (
        <button className="submit-work" disabled={!file || busy} onClick={submit}>
          <Upload size={15} />
          {busy ? 'Đang nộp…' : saved ? 'Nộp lại' : 'Nộp bài'}
        </button>
      )}
    </div>
  );
}

type StudentWork = Submission & { studentId: { name: string; email: string } | null };

export function StudentSubmissions({ materialId }: { materialId: string }) {
  const [items, setItems] = useState<StudentWork[]>();
  const [failed, setFailed] = useState(false);
  return (
    <details
      className="student-submissions"
      onToggle={async (event) => {
        if (!event.currentTarget.open) return;
        setFailed(false);
        setItems(undefined);
        try {
          const { data } = await api.get<{ data: StudentWork[] }>(`/materials/${materialId}/submissions`);
          setItems(data.data);
        } catch {
          setFailed(true);
        }
      }}
    >
      <summary>Bài học sinh đã nộp{items && ` (${items.length})`}</summary>
      {failed
        ? 'Không tải được bài nộp. Đóng và mở lại để thử lại.'
        : !items
          ? 'Đang tải…'
          : !items.length
            ? 'Chưa có bài nộp.'
            : items.map((item) => (
                <div key={item._id}>
                  <span>
                    {item.studentId?.name} · {item.studentId?.email} ·{' '}
                    {new Date(item.submittedAt).toLocaleString('vi-VN')}
                  </span>
                  <a href={downloadUrl(materialId, item)}>
                    <Download size={14} />
                    {item.filename}
                  </a>
                </div>
              ))}
    </details>
  );
}
