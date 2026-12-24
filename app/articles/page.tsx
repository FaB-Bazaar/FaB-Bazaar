import { redirect } from 'next/navigation';

// /articles has no page of its own yet: the list of articles is /guides.
export default function ArticlesIndex() {
  redirect('/guides');
}
