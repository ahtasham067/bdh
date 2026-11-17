'use client';

import React from 'react';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { AdminShell, AdminTitle } from '@/components/ink/admin';
import { Field } from '@/components/ink/form';
import { Notice } from '@/components/ink/notice';
import { authFetch, getAccessToken } from '@/lib/client/auth-session';
import { responseErrorMessage, thrownErrorMessage } from '@/lib/client/errors';

const CREATE_CATEGORY = { action: 'create this category' };

export default function NewCategoryPage() {
  const router = useRouter();
  const [formData, setFormData] = useState({
    name: '',
    description: '',
  });
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      // Create a preview URL
      const reader = new FileReader();
      reader.onloadend = () => {
        setImagePreview(reader.result as string);
        setImageFile(file);
      };
      reader.readAsDataURL(file);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!formData.name.trim()) {
      setError('Please enter a name for the category.');
      return;
    }

    setLoading(true);

    try {
      const token = await getAccessToken('admin');

      // Create FormData for file upload
      const submitData = new FormData();
      submitData.append('category[name]', formData.name);
      submitData.append('category[description]', formData.description);

      if (imageFile) {
        submitData.append('category[image]', imageFile);
      }

      const headers: HeadersInit = {
        // Don't set Content-Type for FormData - let browser set it with boundary
      };

      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }

      const response = await authFetch('admin', '/api/categories', {
        method: 'POST',
        headers,
        body: submitData,
      });

      if (!response.ok) {
        setError(await responseErrorMessage(response, CREATE_CATEGORY));
        setLoading(false);
        return;
      }

      router.push('/admin/categories');
    } catch (err) {
      setError(thrownErrorMessage(err, CREATE_CATEGORY));
      setLoading(false);
    }
  };

  return (
    <AdminShell narrow requires="category.create">
      <AdminTitle back={{ href: '/admin/categories', label: 'Back to categories' }} title="Create new category" />

      {error && <Notice tone="error">{error}</Notice>}

      <form onSubmit={handleSubmit} className="flex flex-col gap-6 rounded-card border border-line bg-surface p-6 sm:p-8">
        <Field label="Category name *" htmlFor="name">
          <Input id="name" name="name" value={formData.name} onChange={handleInputChange} required placeholder="e.g., Electronics, Books" />
        </Field>

        <Field label="Description" htmlFor="description">
          <Textarea
            id="description"
            name="description"
            value={formData.description}
            onChange={handleInputChange}
            placeholder="Brief description of the category"
            rows={4}
          />
        </Field>

        <Field label="Category image" htmlFor="image">
          <Input id="image" name="image" type="file" accept="image/*" onChange={handleImageChange} className="cursor-pointer pl-1.5" />
          {imagePreview && (
            <div className="flex flex-col gap-1">
              <p className="text-[14px] text-ink-muted">Preview:</p>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={imagePreview} alt="Category preview" className="size-32 rounded-[8px] border border-line object-cover" />
            </div>
          )}
        </Field>

        <div className="flex flex-wrap gap-3 border-t border-line pt-6">
          <Button type="submit" size="lg" disabled={loading}>
            {loading ? 'Creating...' : 'Create category'}
          </Button>
          <Button type="button" variant="outline" size="lg" onClick={() => router.back()}>
            Cancel
          </Button>
        </div>
      </form>
    </AdminShell>
  );
}
