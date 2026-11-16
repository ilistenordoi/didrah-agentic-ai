import { ProjectList } from '@/components/project-list';
import { ProjectForm } from '@/components/project-form';

export default function ProjectsPage() {
  return <>
    <div className="page-heading">
      <div><div className="eyebrow"><span className="eyebrow-line"/> مدیریت پروژه‌ها</div><h1>پروژه‌ها</h1><p className="lead">نام پروژه برای شناسایی است؛ شرح مسئله در پرونده راهبردی آن نگهداری می‌شود.</p></div>
    </div>
    <ProjectForm/>
    <section className="panel projects-page-panel" id="brand-strategy" aria-labelledby="all-projects-title">
      <div className="section-heading"><div><span className="section-kicker">فضای کاری شما</span><h2 id="all-projects-title">همه پروژه‌ها</h2></div></div>
      <ProjectList/>
    </section>
  </>;
}
