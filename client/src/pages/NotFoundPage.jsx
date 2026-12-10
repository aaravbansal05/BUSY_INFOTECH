import { Link } from 'react-router-dom';
import { EmptyState } from '../components/ui';

export default function NotFoundPage() {
  return (
    <EmptyState title="Page not found" action={<Link to="/dashboard" className="text-sm font-medium text-indigo-600 hover:underline">Back to dashboard</Link>}>
      The page you are looking for doesn’t exist.
    </EmptyState>
  );
}
