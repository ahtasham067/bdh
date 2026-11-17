'use client';

import React from 'react';

import { useState, useEffect } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { AdminMessage, AdminShell, AdminTitle } from '@/components/ink/admin';
import { Field } from '@/components/ink/form';
import { Notice } from '@/components/ink/notice';
import { isPlaceholderImage } from '@/lib/images';
import { authFetch, getAccessToken, readSession } from '@/lib/client/auth-session';
import { responseErrorMessage, thrownErrorMessage } from '@/lib/client/errors';

const LOAD_CATEGORY = { action: 'load this category', byStatus: { 404: "This category doesn't exist. It may have been removed." } };
const SAVE_CATEGORY = { action: 'save this category' };

interface Category {
  id: number;
  name: string;
  description?: string;
  image?: string;
}

export default function EditCategoryPage() {
  const router = useRouter();
  const params = useParams();
  const categoryId = params.id as string;

  const [category, setCategory] = useState<Category | null>(null);
  const [formData, setFormData] = useState({
    name: '',
    description: '',
  });
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string>('');
  const [currentImage, setCurrentImage] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    // Check auth
    const admin = readSession('admin');
    if (!admin) {
      router.push('/admin/login');
      return;
    }

    // Fetch category
    const fetchCategory = async () => {
      try {
        const token = await getAccessToken('admin');

        const headers: HeadersInit = {
          'Content-Type': 'application/json',
        };

        if (token) {
          headers['Authorization'] = `Bearer ${token}`;
        }

        const response = await authFetch('admin', `/api/categories/${categoryId}`, { headers });
        if (!response.ok) {
          setError(await responseErrorMessage(response, LOAD_CATEGORY));
          return;
        }
        const data = await response.json();
        setCategory(data);
        setFormData({
          name: data.name || '',
          description: data.description || '',
        });
        if (!isPlaceholderImage(data.image)) {
          setCurrentImage(data.image);
          setImagePreview(data.image);
        }
      } catch (err) {
        setError(thrownErrorMessage(err, LOAD_CATEGORY));
      } finally {
        setLoading(false);
      }
    };

    fetchCategory();
  }, [categoryId, router]);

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

    setSaving(true);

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

      const response = await authFetch('admin', `/api/categories/${categoryId}`, {
        method: 'PUT',
        headers,
        body: submitData,
      });

      if (!response.ok) {
        setError(await responseErrorMessage(response, SAVE_CATEGORY));
        setSaving(false);
        return;
      }

      router.push('/admin/categories');
    } catch (err) {
      setError(thrownErrorMessage(err, SAVE_CATEGORY));
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <AdminShell narrow requires="category.update">
        <AdminMessage>Loading category...</AdminMessage>
      </AdminShell>
    );
  }

  if (!category) {
    return (
      <AdminShell narrow requires="category.update">
        <AdminTitle back={{ href: '/admin/categories', label: 'Back to categories' }} title="Edit category" />
        {error && <Notice tone="error">{error}</Notice>}
      </AdminShell>
    );
  }

  return (
    <AdminShell narrow requires="category.update">
      <AdminTitle back={{ href: '/admin/categories', label: 'Back to categories' }} title="Edit category" />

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
          {currentImage && (
            <div className="flex flex-col gap-1">
              <p className="text-[14px] text-ink-muted">Current image:</p>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={currentImage} alt="Current category" className="size-32 rounded-[8px] border border-line bg-tint-stone object-cover" />
            </div>
          )}
          <Input id="image" name="image" type="file" accept="image/*" onChange={handleImageChange} className="cursor-pointer pl-1.5" />
          {imagePreview && (
            <div className="flex flex-col gap-1">
              <p className="text-[14px] text-ink-muted">{imageFile ? 'New image preview:' : 'Preview:'}</p>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={imagePreview} alt="Category preview" className="size-32 rounded-[8px] border border-line object-cover" />
            </div>
          )}
        </Field>

        <div className="flex flex-wrap gap-3 border-t border-line pt-6">
          <Button type="submit" size="lg" disabled={saving}>
            {saving ? 'Saving...' : 'Save changes'}
          </Button>
          <Button type="button" variant="outline" size="lg" onClick={() => router.back()}>
            Cancel
          </Button>
        </div>
      </form>
    </AdminShell>
  );
}
