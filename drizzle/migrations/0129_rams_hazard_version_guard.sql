CREATE OR REPLACE FUNCTION public.rams_hazard_version_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE rid uuid; r public.rams; snap jsonb;
BEGIN
 rid := CASE WHEN TG_OP = 'DELETE' THEN OLD.rams_id ELSE NEW.rams_id END;
 SELECT * INTO r FROM public.rams WHERE id=rid FOR UPDATE;
 IF r.status = 'published' AND (TG_OP IN ('DELETE','INSERT') OR (NEW.activity, NEW.potential_hazard, NEW.who_at_risk, NEW.control_measures, NEW.initial_likelihood, NEW.initial_severity, NEW.residual_likelihood, NEW.residual_severity, NEW.notes) IS DISTINCT FROM (OLD.activity, OLD.potential_hazard, OLD.who_at_risk, OLD.control_measures, OLD.initial_likelihood, OLD.initial_severity, OLD.residual_likelihood, OLD.residual_severity, OLD.notes)) THEN
  snap := jsonb_build_object('rams',to_jsonb(r)-'creator_signature','hazards',COALESCE((SELECT jsonb_agg(to_jsonb(h) ORDER BY h.display_order) FROM public.rams_hazards h WHERE h.rams_id=rid),'[]'::jsonb));
  PERFORM public.rams_log(rid,'new_version',r.version+1,'Hazard editing started a new draft. Previous assessment and signatures retained.',snap);
  UPDATE public.rams SET status='draft',version=r.version+1,updated_at=now() WHERE id=rid;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER rams_hazard_version_guard BEFORE INSERT OR UPDATE OR DELETE ON public.rams_hazards FOR EACH ROW EXECUTE FUNCTION public.rams_hazard_version_guard();