'use client';

import React, { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { Category, CategoryType } from '@/types';

interface CategoriesPanelProps {
  categories: Category[];
  onCreateCategory: (payload: {
    name: string;
    type: CategoryType;
    color: string;
  }) => Promise<void>;
  onDeleteCategory: (id: string) => Promise<void>;
}

export function CategoriesPanel({
  categories,
  onCreateCategory,
  onDeleteCategory,
}: CategoriesPanelProps) {
  const [catName, setCatName] = useState('');
  const [catType, setCatType] = useState<CategoryType>('expense');
  const [catColor, setCatColor] = useState('#15803d');

  async function handleAddCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!catName.trim()) return;
    await onCreateCategory({
      name: catName.trim(),
      type: catType,
      color: catColor,
    });
    setCatName('');
  }

  return (
    <section className="ledger-card rounded-2xl p-5 space-y-4">
      <h2 className="text-base font-medium text-[var(--text-primary)]">إدارة التصنيفات</h2>

      <form onSubmit={handleAddCategory} className="flex flex-wrap items-center gap-2.5">
        <input
          type="text"
          required
          value={catName}
          onChange={(e) => setCatName(e.target.value)}
          placeholder="اسم التصنيف الجديد"
          className="ledger-input h-9 px-3 rounded-lg text-sm flex-1 min-w-[180px]"
        />
        <select
          value={catType}
          onChange={(e) => setCatType(e.target.value as CategoryType)}
          className="ledger-input h-9 px-2.5 rounded-lg text-sm"
        >
          <option value="expense">مصروف</option>
          <option value="income">دخل</option>
        </select>
        <input
          type="color"
          value={catColor}
          onChange={(e) => setCatColor(e.target.value)}
          aria-label="لون التصنيف"
          className="w-9 h-9 rounded-lg border border-[var(--hairline)] bg-transparent cursor-pointer"
        />
        <button
          type="submit"
          className="ledger-btn-primary h-9 px-4 rounded-lg text-sm font-medium flex items-center gap-1.5"
        >
          <Plus size={16} strokeWidth={1.5} />
          <span>إضافة</span>
        </button>
      </form>

      <div className="flex flex-wrap gap-2">
        {categories.map((cat) => (
          <div
            key={cat.id}
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[var(--bg-page)] border border-[var(--hairline)] text-xs"
          >
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: cat.color }}
            />
            <span className="text-[var(--text-primary)]">{cat.name}</span>
            <span className="text-[var(--text-muted)]">
              ({cat.type === 'income' ? 'دخل' : 'مصروف'})
            </span>
            {!cat.isDefault && (
              <button
                type="button"
                onClick={() => onDeleteCategory(cat.id)}
                className="text-[var(--text-muted)] hover:text-[var(--negative)] transition-colors"
                aria-label="حذف التصنيف"
              >
                <Trash2 size={14} strokeWidth={1.5} />
              </button>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
