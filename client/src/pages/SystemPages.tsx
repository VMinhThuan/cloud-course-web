import { ArrowLeft, Compass, LockKeyhole } from 'lucide-react';
import { Link } from 'react-router-dom';
import { brand } from '../config/brand';
export function SystemPage({ code = '404' }: { code?: '403' | '404' }) { return <div className="system-page"><div className="system-icon"><span>{code === '403' ? <LockKeyhole /> : <Compass />}</span></div><p className="eyebrow">{brand.name} · {code}</p><h1>{code === '403' ? 'Bạn chưa có quyền xem trang này.' : 'Trang này đang ở đâu đó.'}</h1><p>{code === '403' ? 'Hãy đăng nhập bằng tài khoản phù hợp để tiếp tục.' : 'Đường dẫn này không tồn tại hoặc đã được chuyển đi.'}</p><Link className="primary-btn" to="/teacher/dashboard"><ArrowLeft size={15} /> Về tổng quan</Link></div>; }
