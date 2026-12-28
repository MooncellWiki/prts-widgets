import type { Particle } from "./particleSystem";

// PC 2801 ParticleSystemRenderer::Sort calls QSort (0xAB1890, 0xAB1C00).
// Equal keys exchange places during partitioning, which affects alpha blending.
// Use descending keys for both directions and leave simulation slots untouched.
export function sortParticles(
  particles: readonly Particle[],
  key: (p: Particle) => number,
) {
  const entries: { particle: Particle; key: number }[] = [];
  for (const particle of particles) {
    if (particle.alive)
      entries.push({ particle, key: Math.fround(key(particle)) });
  }

  function swap(a: number, b: number) {
    const entry = entries[a];
    entries[a] = entries[b];
    entries[b] = entry;
  }

  function orderThree(a: number, b: number, c: number) {
    if (entries[a].key < entries[b].key) swap(a, b);
    if (entries[b].key < entries[c].key) swap(b, c);
    if (entries[a].key < entries[b].key) swap(a, b);
  }

  function partition(first: number, last: number) {
    // Select the median in place (0xAB0D50, 0xAB0F20). For 66 or more
    // entries Unity takes the median of three medians.
    const span = last - first;
    const mid = first + (span >> 1);
    if (span > 64) {
      const step = span >> 3;
      orderThree(first, first + step, first + 2 * step);
      orderThree(mid - step, mid, mid + step);
      orderThree(last - 2 * step, last - step, last);
      orderThree(first + step, mid, last - step);
    } else orderThree(first, mid, last);
    swap(mid, last);

    const pivot = entries[last].key;
    let left = first;
    let right = last - 1;
    while (true) {
      while (entries[left].key > pivot) left++;
      while (right > first && entries[right].key < pivot) right--;
      if (left >= right) break;
      swap(left++, right--);
    }
    swap(left, last);
    return left;
  }

  // QSort falls back to a min-heap after repeated unbalanced partitions.
  // Promote the right child on a tie, then insert the saved entry upward.
  function heapSort(first: number, count: number) {
    function sift(root: number) {
      const entry = entries[first + root];
      let i = root;
      while (2 * i + 1 < count) {
        let child = 2 * i + 1;
        if (
          child + 1 < count &&
          entries[first + child + 1].key <= entries[first + child].key
        )
          child++;
        entries[first + i] = entries[first + child];
        i = child;
      }
      while (i > root) {
        const parent = (i - 1) >> 1;
        if (entries[first + parent].key <= entry.key) break;
        entries[first + i] = entries[first + parent];
        i = parent;
      }
      entries[first + i] = entry;
    }
    for (let i = (count >> 1) - 1; i >= 0; i--) sift(i);
    while (count > 1) {
      swap(first, first + --count);
      sift(0);
    }
  }

  function sort(first: number, end: number) {
    let budget = end - first;
    while (end - first >= 32) {
      if (!budget) return heapSort(first, end - first);
      const pivot = partition(first, end - 1);
      // Recurse on the smaller partition. Only the larger inherits the budget.
      budget = (budget >> 1) + (budget >> 2);
      if (pivot - first < end - pivot - 1) {
        sort(first, pivot);
        first = pivot + 1;
      } else {
        sort(pivot + 1, end);
        end = pivot;
      }
    }
    for (let i = first + 1; i < end; i++) {
      const entry = entries[i];
      let j = i;
      while (j > first && entries[j - 1].key < entry.key) {
        entries[j] = entries[j - 1];
        j--;
      }
      entries[j] = entry;
    }
  }

  sort(0, entries.length);
  return entries.map(({ particle }) => particle);
}
