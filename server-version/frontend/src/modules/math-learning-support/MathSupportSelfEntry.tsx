import { Link } from 'react-router-dom'

type Realm = 'teacher' | 'training'
export const mathSupportSelfPath = (realm: Realm) => '/' + realm + '/math-support/self'

export function MathSupportSelfEntry({ realm, className }: { realm: Realm; className?: string }) {
  return <Link className={className} to={mathSupportSelfPath(realm)}>我的数学教学支持自评</Link>
}
