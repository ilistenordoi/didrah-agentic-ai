import { ProjectList } from '@/components/project-list';
export default function ProjectsPage() {
  return <><div className="page-heading"><div><div className="eyebrow"><span className="eyebrow-line"/> مدیریت کارها</div><h1>پروژه‌ها</h1><p className="lead">مسائل ثبت‌شده و مسیرهای راهبردی آن‌ها را دنبال کنید.</p></div></div><section className="panel projects-page-panel"><div className="section-heading"><div><span className="section-kicker">فضای کاری شما</span><h2>همه پروژه‌ها</h2></div></div><ProjectList/></section></>;
}
