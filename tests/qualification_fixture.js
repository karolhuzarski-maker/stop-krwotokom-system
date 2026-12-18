// Synthetic Supabase SDK for exercising the real browser adapter, without network I/O.
(() => {
  const people = ['Alicja Ćwik','Bartosz Łącki','Dorota Nowak','Piotr Test'].map((display_name,i)=>({
    display_name, instructor_id:'SKS-I-2099-00'+(i+1), stamp:'version-'+i, status:i===3?'expired':'active',
    valid_until:i===3?'2020-01-01':'2099-12-01', created_at:'2026-01-01', enabled:true,
    email:'osoba'+i+'@example.test',code:(''+(i+1)).repeat(32)
  }));
  const db = window.fixture = {
    admin:false, edits:0, failed:false, stale:false, entries:[null,
      {kind:'Ratownik KPP',custom_label:null},{kind:'Inne',custom_label:'Lekarz SOR'},
      {kind:'Pielęgniarz',custom_label:null}]
  };
  const ok = data => ({data,error:null});
  const sdk = {
    auth:{
      getUser:async()=>ok({user:{id:'person-0',email:people[0].email}}),
      onAuthStateChange(){}, signOut:async()=>ok(null)
    },
    functions:{invoke:async()=>ok({status:'ready'})},
    from(table) {
      let action='read', changes=null;
      const where={};
      return {
        select(){return this;},
        eq(key,value){where[key]=value;return this;},
        insert(fields){changes=fields;action='create';return this;},
        update(fields){changes=fields;action='update';return this;},
        delete(){action='delete';return this;},
        async maybeSingle() {
          if (table==='instructor_access') return ok(people[0]);
          if (table!=='sks_instructor_qualifications' || db.failed) return {error:{code:'ERROR'}};
          const prior=db.entries[0];
          if ((where.user_id || changes?.user_id)!=='person-0') throw Error('Wrong user');
          if (action==='read') return ok(prior);
          if (db.stale) return {error:{code:'23505'}};
          if (action!=='create' && where.kind!==prior?.kind) return ok(null);
          db.entries[0]=changes && {kind:changes.kind,custom_label:changes.custom_label};
          db.edits++;
          return ok(db.entries[0] || prior);
        }
      };
    },
    async rpc(method,p) {
      switch (method) {
        case 'portal_has_access':return ok(true);
        case 'portal_is_admin':return ok(db.admin);
        case 'portal_my_credential':return ok(people[0]);
        case 'portal_admin_exam_overview':return ok({mode:'off',items:[]});
        case 'portal_admin_list_courses':return ok([]);
        case 'portal_admin_credential_desk':return ok({mode:'manual',enabled:true,cases:[],
          profiles:people.map((row,i)=>({...row,qualification_kind:db.entries[i]?.kind||null,
            qualification:db.entries[i]?.custom_label || db.entries[i]?.kind || null}))});
        case 'portal_admin_set_qualification':{
          const i=people.findIndex(row=>row.instructor_id===p.p_id);
          if (!db.admin || i<0 || p.p_stamp!==people[i].stamp) return {error:{code:'ERROR'}};
          if (db.stale || JSON.stringify(db.entries[i])!==JSON.stringify(p.p_previous)) return ok({status:'stale'});
          db.entries[i]=p.p_kind ? {kind:p.p_kind,custom_label:p.p_custom_label} : null;
          db.edits++;
          return ok({status:'saved',kind:p.p_kind,custom_label:p.p_custom_label});
        }
        default:throw Error('Unexpected method '+method);
      }
    }
  };
  window.supabase={createClient:()=>sdk};
})();
