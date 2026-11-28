import { LandingDownloadPage } from '@/components/LandingDownloadPage';
import { MasrofatApp } from '@/components/MasrofatApp';

export default function HomePage() {
  if (process.env.NEXT_PUBLIC_APP_MODE === 'standalone') {
    return <MasrofatApp />;
  }
  return <LandingDownloadPage />;
}
