import { requireAuth } from '../services/auth.js';
import { supabase } from '../config/supabase.js';
import {
  listAdminDriveFolder,
  downloadAdminDriveFile,
  listAdminDropboxFolder,
  downloadAdminDropboxFile
} from '../services/admin-ai-cloud.js';

const logOutput = document.getElementById('log-output');
const startBtn = document.getElementById('start-btn');

function log(msg, type = 'info') {
  const el = document.createElement('div');
  el.className = `log-entry log-${type}`;
  el.textContent = `[${new Date().toLocaleTimeString()}] ${msg}`;
  logOutput.appendChild(el);
  logOutput.scrollTop = logOutput.scrollHeight;
}

document.addEventListener('DOMContentLoaded', async () => {
  try {
    await requireAuth('/admin/index.html');
    log('Authenticated successfully.', 'success');
  } catch (err) {
    return;
  }

  startBtn.addEventListener('click', async () => {
    startBtn.disabled = true;
    log('Starting migration...', 'info');

    const { data: boats, error } = await supabase
      .from('boats')
      .select('id, name, photo_link, slug')
      .not('photo_link', 'is', null);

    if (error) {
      log(`Error fetching boats: ${error.message}`, 'error');
      startBtn.disabled = false;
      return;
    }

    log(`Found ${boats.length} boats to process.`, 'info');

    for (const boat of boats) {
      try {
        // Skip if already migrated
        const { data: existing } = await supabase
          .from('boat_images')
          .select('id')
          .eq('boat_id', boat.id);
        
        if (existing && existing.length > 0) {
          log(`Skipping ${boat.name} - Already has ${existing.length} images.`, 'info');
          continue;
        }

        log(`Processing boat: ${boat.name}`, 'info');
        
        let link = boat.photo_link;
        if (!link.startsWith('http')) link = 'https://' + link;

        if (link.includes('drive.google.com')) {
          await processGoogleDrive(boat, link);
        } else if (link.includes('dropbox.com')) {
          await processDropbox(boat, link);
        } else {
          log(`Skipping unknown link format: ${link}`, 'warning');
        }
      } catch (err) {
        log(`Error processing ${boat.name}: ${err.message}`, 'error');
      }
    }

    log('Migration completed!', 'success');
    startBtn.disabled = false;
  });
});

async function processGoogleDrive(boat, url) {
  const match = url.match(/folders\/([a-zA-Z0-9_-]+)/);
  if (!match) {
    log(`Could not extract Drive folder ID from ${url}`, 'warning');
    return;
  }
  const folderId = match[1];

  const files = await listAdminDriveFolder(folderId, { supabase });
  log(`Found ${files.length} images in Google Drive.`, 'info');

  await uploadFiles(boat, files.map(f => ({
    id: f.id,
    name: f.name,
    downloadFn: async () => await downloadAdminDriveFile(f.id, { supabase })
  })));
}

async function processDropbox(boat, url) {
  const files = await listAdminDropboxFolder(url, { supabase });
  log(`Found ${files.length} media files in Dropbox folder.`, 'info');

  await uploadFiles(boat, files.map(f => ({
    id: f.id,
    name: f.name,
    downloadFn: async () => {
      await new Promise(r => setTimeout(r, 300));
      return await downloadAdminDropboxFile(url, f.name, { supabase });
    }
  })));
}

async function uploadFiles(boat, files) {
  let sortOrder = 10;

  for (const file of files) {
    try {
      log(`Downloading ${file.name}...`, 'info');
      const blob = await file.downloadFn();
      
      const fileExt = file.name.split('.').pop() || 'jpg';
      const storagePath = `boats/${boat.slug}/${Date.now()}_${Math.random().toString(36).substring(7)}.${fileExt}`;
      
      log(`Uploading to Supabase...`, 'info');
      const { error: uploadError } = await supabase.storage
        .from('images')
        .upload(storagePath, blob, { contentType: blob.type || `image/${fileExt}` });

      if (uploadError) throw uploadError;

      const { data: publicUrlData } = supabase.storage
        .from('images')
        .getPublicUrl(storagePath);
      
      const publicUrl = publicUrlData.publicUrl;

      log(`Saving DB record...`, 'info');
      const { error: dbError } = await supabase
        .from('boat_images')
        .insert({
          boat_id: boat.id,
          url: publicUrl,
          alt_text: `${boat.name} - ${file.name}`,
          is_primary: false,
          sort_order: sortOrder
        });

      if (dbError) throw dbError;

      log(`Successfully migrated ${file.name}`, 'success');
      sortOrder++;
    } catch (err) {
      log(`Failed to process ${file.name}: ${err.message}`, 'error');
    }
  }
}
