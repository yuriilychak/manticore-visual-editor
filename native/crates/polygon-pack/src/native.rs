//! Run an atlas candidate locally, retaining the same coordinate precision and
//! deterministic generation order as the browser worker pool.
use crate::{begin, nfp, prepare};
use rayon::prelude::*;

#[derive(Debug, PartialEq)]
pub struct Placement {
    pub index: usize,
    pub x: f32,
    pub y: f32,
    pub rotation: u16,
}

fn pop(input: &mut &[f64]) -> Option<usize> {
    let (first, rest) = input.split_first()?;
    *input = rest;
    Some(*first as usize)
}

fn block<'a>(input: &mut &'a [f64]) -> Option<&'a [f64]> {
    let length = pop(input)?;
    let (data, rest) = input.split_at_checked(length)?;
    *input = rest;
    Some(data)
}

pub fn use_skyline(outlines: usize, vertices: usize) -> bool {
    outlines > 256 || vertices > 8192
}

/// Inputs are disjoint, arranged outlines. Keep source indices through area sorting.
pub fn pack_square(
    side: u16,
    polygons: &[Vec<i32>],
    mut progress: impl FnMut(u8),
) -> Option<Vec<Placement>> {
    if !(32..=4096).contains(&side)
        || !side.is_power_of_two()
        || polygons.is_empty()
        || polygons.len() > 32768
    {
        return None;
    }
    if use_skyline(
        polygons.len(),
        polygons.iter().map(|points| points.len() / 2).sum(),
    ) {
        return crate::skyline::pack(usize::from(side), polygons, progress);
    }
    // Atlas defaults: tolerance .30, spacing 4, rotations 4, population 12, mutation 10.
    let config = (30 | 4 << 7 | 4 << 12 | 12 << 17 | 10 << 24) as f64;
    let s = f64::from(side);
    let mut input = vec![
        3.,
        config,
        polygons.len() as f64,
        4.,
        0.,
        0.,
        s,
        0.,
        s,
        s,
        0.,
        s,
    ];
    for (index, points) in polygons.iter().enumerate() {
        if !(6..=512).contains(&points.len())
            || !points.len().is_multiple_of(2)
            || points.iter().any(|p| !(0..=21474).contains(p))
        {
            return None;
        }
        input.extend([index as f64, (points.len() / 2) as f64]);
        input.extend(points.iter().copied().map(f64::from));
    }
    let prepared = prepare::expand_compact(&prepare::compact_result(&prepare::generate(input))?)?;
    let mut tree = prepared.get(6 + prepared[5] as usize * 2..)?;
    if pop(&mut tree)? != polygons.len() {
        return None;
    }
    let mut sources = Vec::new();
    for _ in polygons {
        sources.push(pop(&mut tree)?);
        let vertices = pop(&mut tree)?;
        if pop(&mut tree)? != 0 {
            return None;
        }
        tree = tree.get(vertices * 2..)?;
    }
    let request = |command: f64, data: &[f64]| {
        let mut values = vec![0., command, config, prepared.len() as f64];
        values.extend_from_slice(&prepared);
        values.push(data.len() as f64);
        values.extend_from_slice(data);
        values
    };
    let mut state = Vec::new();
    let mut cache = vec![0.];
    let mut best = None;
    let mut fitness = f64::INFINITY;
    for iteration in 1..=8 {
        let mut start = request(5., &state);
        start.extend_from_slice(&cache);
        let begun = begin::generate(start);
        let mut cursor = begun.as_slice();
        if pop(&mut cursor)? != 1 {
            return None;
        }
        let mut finish = request(6., block(&mut cursor)?);
        let jobs = (0..pop(&mut cursor)?)
            .map(|_| block(&mut cursor))
            .collect::<Option<Vec<_>>>()?;
        // Indexed parallel collection preserves pair order for deterministic cache merges.
        let results = jobs
            .par_iter()
            .map(|job| {
                let contours = nfp::generate(job.to_vec());
                nfp::expand_compact_result(&nfp::compact_result(&contours)?)
            })
            .collect::<Option<Vec<_>>>()?;
        finish.push(results.len() as f64);
        for result in results {
            finish.push(result.len() as f64);
            finish.extend(result);
        }
        let completed = begin::complete(finish);
        let mut cursor = completed.as_slice();
        if pop(&mut cursor)? != 1 {
            return None;
        }
        state = block(&mut cursor)?.to_vec();
        cache = block(&mut cursor)?.to_vec();
        let count = pop(&mut cursor)?;
        progress(iteration);
        let &[score, _, _, bins, ref rest @ ..] = cursor else {
            return None;
        };
        if score >= fitness {
            continue;
        }
        fitness = score;
        if bins != 1. || rest.first() != Some(&(count as f64)) || rest.len() != 1 + 4 * count {
            continue;
        }
        let mut seen = vec![false; count];
        let mut placements = Vec::with_capacity(count);
        for &[id, x, y, rotation] in rest[1..].as_chunks::<4>().0 {
            let index = *sources.get(id as usize)?;
            if std::mem::replace(seen.get_mut(index)?, true) {
                return None;
            }
            placements.push(Placement {
                index,
                x: x as f32,
                y: y as f32,
                rotation: rotation as u16,
            });
        }
        best = Some(placements);
    }
    best
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn restores_input_indices_and_runs_all_generations() {
        let parts = vec![vec![2, 2, 10, 2, 2, 10], vec![12, 2, 26, 2, 26, 16, 12, 16]];
        let mut steps = Vec::new();
        let layout = pack_square(64, &parts, |n| steps.push(n)).unwrap();
        assert_eq!(steps, (1..=8).collect::<Vec<_>>());
        assert_eq!(layout.len(), 2);
        assert_ne!(layout[0].index, layout[1].index);
        assert_eq!(Some(layout), pack_square(64, &parts, |_| {}));
    }
}
