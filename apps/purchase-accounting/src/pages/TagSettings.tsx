import { useState, useEffect } from 'react';
import { ArrowLeft, GripVertical, Plus, Trash2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Tag, TAG_COLORS } from '@/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useFirebaseTags, useFirebaseBusinessNumberText, useFirebaseSnackCopyText } from '@/hooks/useFirebase';
import { DEFAULT_TAGS } from '@/types';
import { cn } from '@/lib/utils';
import { useFirebaseSnackBudgetRate } from '@/hooks/useFirebase';
import { validSnackBudgetRate } from '@/lib/snack-budget';
import { toast } from 'sonner';
import {
  DndContext,
  DragEndEvent,
  PointerSensor,
  useSensor,
  useSensors,
  closestCenter,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

interface SortableTagRowProps {
  tag: Tag;
  isEditing: boolean;
  tempName: string;
  onTempNameChange: (name: string) => void;
  onStartEditing: () => void;
  onNameSubmit: () => void;
  onColorChange: (color: string) => void;
  onDelete: () => void;
}

function SortableTagRow({
  tag,
  isEditing,
  tempName,
  onTempNameChange,
  onStartEditing,
  onNameSubmit,
  onColorChange,
  onDelete,
}: SortableTagRowProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: tag.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn(
        'bg-card rounded-lg p-4 border border-border flex items-center gap-3',
        isDragging && 'opacity-60 shadow-lg'
      )}
    >
      <button
        type="button"
        className="h-10 w-8 flex items-center justify-center rounded-md text-muted-foreground touch-none active:text-primary"
        aria-label={`拖曳排序 ${tag.name}`}
        {...attributes}
        {...listeners}
      >
        <GripVertical className="w-4 h-4" />
      </button>

      {isEditing ? (
        <Input
          value={tempName}
          onChange={(e) => onTempNameChange(e.target.value)}
          onBlur={onNameSubmit}
          onKeyDown={(e) => e.key === 'Enter' && onNameSubmit()}
          className="flex-1"
          autoFocus
        />
      ) : (
        <button
          onClick={onStartEditing}
          className="flex-1 text-left font-medium hover:text-primary"
        >
          {tag.name}
        </button>
      )}

      <Select
        value={tag.color}
        onValueChange={onColorChange}
      >
        <SelectTrigger className="w-10 h-10 p-0 flex items-center justify-center">
          <div className={cn('w-6 h-6 rounded', `bg-tag-${tag.color}`)} />
        </SelectTrigger>
        <SelectContent>
          {TAG_COLORS.map((color) => (
            <SelectItem key={color.value} value={color.value}>
              <div className={cn('w-6 h-6 rounded', color.class)} />
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Button
        variant="ghost"
        size="icon"
        onClick={onDelete}
        className="text-destructive hover:text-destructive"
      >
        <Trash2 className="w-4 h-4" />
      </Button>
    </div>
  );
}

export default function TagSettings() {
  const navigate = useNavigate();
  const { perPerson, loading: rateLoading, error: rateError, savePerPerson } = useFirebaseSnackBudgetRate();
  const [rateInput, setRateInput] = useState('');
  const [rateSaving, setRateSaving] = useState(false);
  useEffect(() => { if (!rateLoading && !rateError) setRateInput(String(perPerson)); }, [perPerson, rateLoading, rateError]);
  const handleRateSubmit = async () => {
    if (rateLoading || rateError || rateSaving) return;
    const value = Number(rateInput);
    if (!rateInput.trim() || !validSnackBudgetRate(value)) {
      toast.error('每人預算須為 0 至 1,000,000 元，最多兩位小數');
      return;
    }
    if (value === perPerson) return;
    setRateSaving(true);
    try {
      await savePerPerson(value);
      toast.success('每人零食預算已儲存');
    } catch {
      toast.error('每人零食預算儲存失敗，請再試一次');
    } finally { setRateSaving(false); }
  };
  const { tags: firebaseTags, loading: tagsLoading, saveTags } = useFirebaseTags();
  const {
    businessNumberText: firebaseBusinessNumberText,
    loading: businessNumberLoading,
    saveBusinessNumberText,
  } = useFirebaseBusinessNumberText();
  const {
    snackCopyText: firebaseSnackCopyText,
    loading: snackCopyTextLoading,
    saveSnackCopyText,
  } = useFirebaseSnackCopyText();
  const [tags, setTags] = useState<Tag[]>(DEFAULT_TAGS);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [tempName, setTempName] = useState('');
  const [businessNumberText, setBusinessNumberText] = useState('');
  const [snackCopyText, setSnackCopyText] = useState('');
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    })
  );

  const normalizeTagOrder = (items: Tag[]) =>
    items.map((tag, index) => ({ ...tag, order: index }));

  // 同步 Firebase 資料到本地 state
  useEffect(() => {
    if (!tagsLoading && firebaseTags.length > 0) {
      setTags(normalizeTagOrder(firebaseTags));
    }
  }, [firebaseTags, tagsLoading]);

  useEffect(() => {
    if (!businessNumberLoading) {
      setBusinessNumberText(firebaseBusinessNumberText);
    }
  }, [firebaseBusinessNumberText, businessNumberLoading]);

  useEffect(() => {
    if (!snackCopyTextLoading) {
      setSnackCopyText(firebaseSnackCopyText);
    }
  }, [firebaseSnackCopyText, snackCopyTextLoading]);

  const handleAddTag = async () => {
    const newTag: Tag = {
      id: `tag-${Date.now()}`,
      name: '新標籤',
      color: 'sky',
      order: tags.length,
    };
    const updatedTags = normalizeTagOrder([...tags, newTag]);
    setTags(updatedTags);
    await saveTags(updatedTags);
  };

  const handleUpdateTag = async (id: string, updates: Partial<Tag>) => {
    const updatedTags = normalizeTagOrder(tags.map(tag => tag.id === id ? { ...tag, ...updates } : tag));
    setTags(updatedTags);
    await saveTags(updatedTags);
  };

  const handleDeleteTag = async (id: string) => {
    const updatedTags = normalizeTagOrder(tags.filter(tag => tag.id !== id));
    setTags(updatedTags);
    await saveTags(updatedTags);
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const oldIndex = tags.findIndex((tag) => tag.id === active.id);
    const newIndex = tags.findIndex((tag) => tag.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;

    const updatedTags = normalizeTagOrder(arrayMove(tags, oldIndex, newIndex));
    setTags(updatedTags);
    await saveTags(updatedTags);
  };

  const handleNameSubmit = async (id: string) => {
    if (tempName.trim()) {
      await handleUpdateTag(id, { name: tempName });
    }
    setEditingId(null);
  };

  const handleBusinessNumberSubmit = async () => {
    if (businessNumberText === firebaseBusinessNumberText) return;
    await saveBusinessNumberText(businessNumberText);
  };

  const handleSnackCopyTextSubmit = async () => {
    if (snackCopyText === firebaseSnackCopyText) return;
    await saveSnackCopyText(snackCopyText);
  };

  const loading = tagsLoading || businessNumberLoading || snackCopyTextLoading;

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary mx-auto mb-4"></div>
          <p className="text-muted-foreground">載入中...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <header className="h-16 flex-shrink-0 bg-card/80 backdrop-blur-sm border-b border-border px-4 flex items-center gap-3 pt-[env(safe-area-inset-top)]">
        <Button
          variant="ghost"
          size="icon"
          onClick={() => navigate('/')}
        >
          <ArrowLeft className="w-5 h-5" />
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => { window.location.href = '/'; }}
          className="h-8 px-2 text-xs font-bold"
        >
          工具箱
        </Button>
        <h1 className="font-bold text-xl">設定</h1>
      </header>

      <div className="flex-1 p-4 space-y-6 overflow-y-auto">
        <div className="space-y-3">
          <h2 className="font-semibold text-lg">統編</h2>
          <div className="bg-card rounded-lg p-4 border border-border">
            <Textarea
              value={businessNumberText}
              onChange={(event) => setBusinessNumberText(event.target.value)}
              onBlur={handleBusinessNumberSubmit}
              rows={5}
              placeholder="輸入要複製的統編文字"
              className="min-h-28 resize-y"
            />
          </div>
        </div>

        <div className="space-y-3">
          <h2 className="font-semibold text-lg">零食</h2>
          <div className="flex flex-wrap items-center gap-3">
            <label htmlFor="snack-budget-rate" className="text-sm font-medium">每人每月預算（元）</label>
            <Input
              id="snack-budget-rate"
              value={rateInput}
              inputMode="decimal"
              className="w-32 text-right tabular-nums"
              disabled={rateLoading || !!rateError || rateSaving}
              onChange={event => setRateInput(event.target.value)}
              onFocus={event => event.target.select()}
              onBlur={handleRateSubmit}
              onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }}
            />
            {rateError && <span role="alert" className="text-sm text-destructive">{rateError}</span>}
          </div>
          <div className="bg-card rounded-lg p-4 border border-border">
            <Textarea
              value={snackCopyText}
              onChange={(event) => setSnackCopyText(event.target.value)}
              onBlur={handleSnackCopyTextSubmit}
              rows={5}
              placeholder="輸入按下零食按鈕時要複製的文字"
              className="min-h-28 resize-y"
            />
          </div>
        </div>

        {/* 標籤設定 */}
        <div className="space-y-3">
          <h2 className="font-semibold text-lg">標籤管理</h2>
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={handleDragEnd}
          >
            <SortableContext
              items={tags.map((tag) => tag.id)}
              strategy={verticalListSortingStrategy}
            >
              <div className="space-y-3">
                {tags.map((tag) => (
                  <SortableTagRow
                    key={tag.id}
                    tag={tag}
                    isEditing={editingId === tag.id}
                    tempName={tempName}
                    onTempNameChange={setTempName}
                    onStartEditing={() => {
                      setEditingId(tag.id);
                      setTempName(tag.name);
                    }}
                    onNameSubmit={() => handleNameSubmit(tag.id)}
                    onColorChange={(color) => handleUpdateTag(tag.id, { color })}
                    onDelete={() => handleDeleteTag(tag.id)}
                  />
                ))}
              </div>
            </SortableContext>
          </DndContext>

          <Button
            variant="outline"
            className="w-full"
            onClick={handleAddTag}
          >
            <Plus className="w-4 h-4 mr-2" />
            新增標籤
          </Button>
        </div>
      </div>
    </div>
  );
}
