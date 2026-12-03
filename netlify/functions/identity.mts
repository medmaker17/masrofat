import type { UserValidateEvent } from '@netlify/functions';
import { verifyEmailDomainHasMx } from '../../src/lib/auth/email-mx';

export default {
  async userValidate(event: UserValidateEvent) {
    const email = event.user?.email || '';
    const check = await verifyEmailDomainHasMx(email);
    if (!check.valid) {
      return event.deny();
    }
  },
};
