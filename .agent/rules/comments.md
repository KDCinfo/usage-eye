---
trigger: always_on
---

Add comments explaining:

- Why the code exists (not what it does; names should help with that)
- Any tricky logic

Provide `//` comment descriptions for **trivial** functions.

Use JSDoc for classes and **non-trivial** functions:

```typescript
/**
 * Calculates user's total points
 * @param userId - The user's ID
 * @returns Total points earned
 */
function getTotalPoints(userId: string): number {
  // implementation
}
```
